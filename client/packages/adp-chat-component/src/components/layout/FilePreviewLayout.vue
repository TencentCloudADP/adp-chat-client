<script lang="ts">
import type { FilePreviewI18n, ThemeProps } from '../../model/type';
import { themePropsDefaults } from '../../model/type';

export interface FilePreviewLayoutProps extends ThemeProps {
    /** 是否显示预览面板 */
    visible?: boolean;
    /** 是否移动端（预览面板占满宽度，文档列表改为抽屉式弹出） */
    isMobile?: boolean;
    /** 当前会话ID */
    conversationId?: string;
    /** 当前应用ID */
    applicationId?: string;
    /** 国际化文本 */
    i18n?: FilePreviewI18n;
}
</script>

<script setup lang="ts">
import { ref, computed, watch, onUnmounted, nextTick } from 'vue';
import { Icon as TIcon, Drawer as TDrawer } from 'tdesign-vue-next';
import FilePreview from '../FilePreview/index.vue';
import FileDir from '../FileDir/index.vue';
import { defaultFilePreviewI18n } from '../../model/type';
import { describeConversation, listDir } from '../../service/api';
import type { DirEntry } from '../../service/api';
import CustomizedIcon from '../CustomizedIcon.vue';


const props = withDefaults(defineProps<FilePreviewLayoutProps>(), {
    ...themePropsDefaults,
    visible: false,
    isMobile: false,
    conversationId: '',
    applicationId: '',
    i18n: () => ({}),
});

// 合并默认值和传入值
const i18n = computed(() => ({
    ...defaultFilePreviewI18n,
    ...props.i18n,
}));

/**
 * 响应式移动视口检测：
 * 父组件的 isMobile prop 是一次性 computed（依赖挂载时的 UA/视口状态，
 * F12 切换设备模拟后不刷新页面不会重算），此处额外用 matchMedia 实时监听，
 * 两者任一命中即视为移动端，保证移动布局随视口变化即时生效
 */
const isMobileViewport = ref(false);
if (typeof window !== 'undefined' && window.matchMedia) {
    const mq = window.matchMedia('(max-width: 768px)');
    const syncViewport = (e: MediaQueryList | MediaQueryListEvent) => {
        isMobileViewport.value = e.matches;
    };
    syncViewport(mq);
    mq.addEventListener?.('change', syncViewport);
    onUnmounted(() => mq.removeEventListener?.('change', syncViewport));
}

/** 最终移动端模式：外部传入 || 视口媒体查询 */
const isMobileView = computed(() => props.isMobile || isMobileViewport.value);

const emit = defineEmits<{
    (e: 'close'): void;
    (e: 'select', entry: { name: string; type: string; path: string }): void;
}>();

/**
 * 当前预览的文件路径（工作区路径模式，如 /workdir/main.py）
 */
const previewFilePath = ref('');

/**
 * 预览文件 URL（COS 直连模式，对齐 webim cosFileUrl）
 * 有值时 FilePreview 直接用此 URL 预览，不等目录树加载、不走 fetchFile 路径解析
 */
const previewFileUrl = ref('');

/** 预览文件显示名（直连模式下由外部指定） */
const previewDisplayName = ref('');

/** 最近查看的文件名（用户手动打开文件树时用于高亮定位） */
const lastViewedFileName = ref('');

/** 深度搜索定位中（定位期间预览区显示 loading，避免白屏） */
const locating = ref(false);

/** FileDir 组件引用（用于委托按文件名定位文件） */
const fileDirRef = ref<InstanceType<typeof FileDir> | null>(null);

/** 从路径中提取文件名 */
const previewFileName = computed(() => {
    if (previewDisplayName.value) return previewDisplayName.value;
    if (!previewFilePath.value) return '';
    const parts = previewFilePath.value.split('/');
    return parts[parts.length - 1] || '';
});

/** 是否显示文档列表列（从工具调用查看时隐藏） */
const dirVisible = ref(true);

/** 统一管理的 workspaceId，作为 prop 传给子组件，避免子组件重复请求 */
const workspaceId = ref('');

/** 正在进行中的 fetchWorkspaceId 请求 */
let fetchWorkspaceIdPromise: Promise<string> | null = null;

/**
 * 获取 workspaceId（带缓存和并发控制），结果保存到 workspaceId ref 中
 */
async function fetchWorkspaceId(): Promise<string> {
    if (workspaceId.value) return workspaceId.value;
    if (!props.conversationId || !props.applicationId) return '';

    if (fetchWorkspaceIdPromise) return fetchWorkspaceIdPromise;

    fetchWorkspaceIdPromise = (async () => {
        try {
            const res = await describeConversation(
                { ConversationId: props.conversationId, Type: 5 },
                props.applicationId
            );
            workspaceId.value = res.Workspace?.WorkspaceId || '';
        } catch (error) {
            console.error('[FilePreviewLayout] 获取 workspaceId 失败:', error);
        }
        fetchWorkspaceIdPromise = null;
        return workspaceId.value;
    })();

    return fetchWorkspaceIdPromise;
}

// 监听 conversationId / applicationId 变化，重置缓存
// 如果此时面板和文档列表都可见，则立即重新拉取；否则等待下面的 watch 调度
watch(
    [() => props.conversationId, () => props.applicationId],
    () => {
        workspaceId.value = '';
        fetchWorkspaceIdPromise = null;
        deepSearchEntries = null; // 会话/应用变化，文件列表缓存一并失效
        if (props.visible && dirVisible.value && props.applicationId) {
            fetchWorkspaceId();
        }
    },
);

// 监听面板可见性、文件列表可见性和 applicationId，FileDir 真正展示时才去获取 workspaceId
// 注意：必须加 immediate: true，否则首次挂载时如果这些值都已就绪，watch 不会触发，
// workspaceId 就永远拿不到，FileDir 会一直卡在 loading 直到超时。
// 同时把 applicationId 也纳入监听源，避免 applicationId 后到时错过一次调度。
watch(
    [() => props.visible, dirVisible, () => props.applicationId],
    ([panelVisible, dirShow, appId]) => {
        if (panelVisible && dirShow && !workspaceId.value && appId) {
            fetchWorkspaceId();
        }
    },
    { immediate: true }
);

// ========== 拖拽调整预览面板宽度 ==========
const previewPanelWidth = ref(600);
const MIN_PANEL_WIDTH = 280;
const MAX_PANEL_WIDTH = 1000;

let isResizing = false;
let startX = 0;
let startWidth = 0;

const onResizeStart = (e: MouseEvent) => {
    isResizing = true;
    startX = e.clientX;
    startWidth = previewPanelWidth.value;
    document.addEventListener('mousemove', onResizeMove);
    document.addEventListener('mouseup', onResizeEnd);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
};

const onResizeMove = (e: MouseEvent) => {
    if (!isResizing) return;
    const diff = startX - e.clientX;
    let newWidth = startWidth + diff;
    newWidth = Math.max(MIN_PANEL_WIDTH, Math.min(MAX_PANEL_WIDTH, newWidth));
    previewPanelWidth.value = newWidth;
};

const onResizeEnd = () => {
    isResizing = false;
    document.removeEventListener('mousemove', onResizeMove);
    document.removeEventListener('mouseup', onResizeEnd);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
};

onUnmounted(() => {
    document.removeEventListener('mousemove', onResizeMove);
    document.removeEventListener('mouseup', onResizeEnd);
});

/**
 * 处理文件目录点击选中
 * 将文件路径传给 FilePreview，由 FilePreview 内部调用 FetchFile 获取预览 URL
 */
const handleFileDirSelect = async (entry: { name: string; type: string; path: string }) => {
    if (!props.applicationId) return;

    // 切换到路径模式（用户从目录树手动选择文件）
    previewFileUrl.value = '';
    previewDisplayName.value = entry.name;
    previewFilePath.value = entry.path;

    // 移动端：文档列表是抽屉式弹出，选中文件后收起抽屉直接看预览
    if (isMobileView.value) {
        dirVisible.value = false;
    }

    emit('select', entry);
};

/**
 * 深度搜索结果缓存（/workdir 全量文件列表）
 * 避免重复点击"查看"时重复请求；未命中（可能是新生成的文件）或预览失败时自动重拉
 */
let deepSearchEntries: DirEntry[] | null = null;

/**
 * 在目录条目中宽松匹配文件：精确文件名 → 路径后缀
 * （工具下发的 FileName 可能带路径前缀，如 workdir/报告.md）
 */
function findFileEntry(entries: DirEntry[], fileName: string): DirEntry | undefined {
    return (
        entries.find(e => e.type === 'FILE_TYPE_FILE' && e.name === fileName) ||
        entries.find(e => e.type === 'FILE_TYPE_FILE' && e.path.endsWith('/' + fileName))
    );
}

/**
 * 深度搜索定位真实路径并用路径模式预览（fetchFile 链路，与目录树点击一致）
 * 匹配：精确文件名 → 路径后缀
 * 缓存：列表已加载过时直接匹配，不再重复请求
 * 降级：未找到真实路径时回退 URL 直连（新鲜消息的 COS URL 可能仍有效）
 */
const locateAndPreview = async (fileName: string, fallbackUrl = '') => {
    if (!props.applicationId || !fileName) return;

    // 缓存命中：列表已加载过，直接匹配预览（不发请求、不显示 loading）
    if (deepSearchEntries) {
        const cached = findFileEntry(deepSearchEntries, fileName);
        if (cached) {
            previewFileUrl.value = '';
            previewDisplayName.value = cached.name;
            previewFilePath.value = cached.path;
            return;
        }
    }

    locating.value = true;
    try {
        await fetchWorkspaceId();
        if (!workspaceId.value) {
            throw new Error('workspaceId 未就绪');
        }
        const resp = await listDir(
            {
                app_id: props.applicationId,
                path: '/workdir',
                depth: 5,
                workspace_id: workspaceId.value,
            },
            props.applicationId
        );
        const entries: DirEntry[] = resp.entries || [];
        // 更新缓存，后续点击"查看"直接复用
        deepSearchEntries = entries;
        // 宽松匹配：精确名 → 路径后缀
        const found = findFileEntry(entries, fileName);
        if (found) {
            // 找到真实路径 → fetchFile 预览（可靠链路）
            previewFileUrl.value = '';
            previewDisplayName.value = found.name;
            previewFilePath.value = found.path;
            return;
        }
        // 未找到真实路径 → 回退 URL 直连（若提供）
        if (fallbackUrl) {
            previewFileUrl.value = fallbackUrl;
            previewDisplayName.value = fileName;
            previewFilePath.value = '';
            return;
        }
        // 无 URL → 简单路径（最后尝试）
        throw new Error('未找到文件');
    } catch (error) {
        console.warn('[FilePreviewLayout] 深度搜索定位失败:', error);
        // 最终回退：URL 直连（新鲜消息）→ 简单路径
        if (fallbackUrl) {
            previewFileUrl.value = fallbackUrl;
            previewDisplayName.value = fileName;
            previewFilePath.value = '';
        } else {
            previewFileUrl.value = '';
            previewDisplayName.value = fileName;
            previewFilePath.value = '/workdir/' + fileName;
        }
    } finally {
        locating.value = false;
    }
};

/**
 * 处理预览错误：URL 直连失败（COS 签名过期等）时降级到简单路径模式重试
 */
const handlePreviewError = async (err: Error) => {
    console.error('[FilePreviewLayout] FilePreview error:', err);
    // 缓存可能已陈旧（文件被删除/移动），失效后下次点击重新拉取
    deepSearchEntries = null;
    if (previewFileUrl.value && lastViewedFileName.value) {
        // URL 直连失败 → 简单路径模式最后尝试
        previewFileUrl.value = '';
        previewFilePath.value = '/workdir/' + lastViewedFileName.value;
    }
};

/**
 * 关闭文档列表列（由 FileDir 的关闭按钮触发）
 * 只隐藏文档列表列，不关闭整个面板
 */
const handleCloseDir = () => {
    dirVisible.value = false;
    // 如果没有预览文件，则关闭整个面板
    if (!previewFilePath.value) {
        emit('close');
    }
};

/**
 * 关闭文件预览区域（由 FilePreview 关闭按钮触发）
 * 如果当前文档列表是隐藏的（通过"查看"打开的纯预览模式），则直接关闭整个面板
 */
const handleClosePreview = () => {
    previewFilePath.value = '';
    previewFileUrl.value = '';
    previewDisplayName.value = '';
    if (!dirVisible.value) {
        emit('close');
        return;
    }
    if (isMobileView.value) {
        // 移动端抽屉为覆盖式弹出，无并排文档列表形态：收起抽屉并关闭面板
        dirVisible.value = false;
        emit('close');
    }
    // 桌面端保留文档列表面板
};

/**
 * 切换文档列表列的可见性（由预览区标题栏图标触发）
 */
const toggleDirVisible = () => {
    dirVisible.value = !dirVisible.value;
};

// 用户手动打开文件树时，高亮最近查看的文件（对齐 webim 树选中态）
watch(dirVisible, async (visible) => {
    if (visible && lastViewedFileName.value) {
        await nextTick();
        fileDirRef.value?.locateAndActivate(lastViewedFileName.value);
    }
});

defineExpose({
    /**
     * 设置预览文件（对齐 webim：直接打开预览，不主动展开文件树）
     *
     * @param info 文件信息（name 支持带路径前缀，取末段作为文件名）
     * @param keepDirState 面板此前已打开时传 true：保持文档列表当前开关状态
     *   （树开着不关闭并高亮选中该文件，树关着不展开）；
     *   由"查看"新打开面板时传 false（默认，纯预览模式）
     *
     * 预览策略（按可靠性排序）：
     * 1. 深度搜索真实路径 → fetchFile 预览（与目录树点击同一链路，最可靠）
     * 2. 未找到 → URL 直连（新鲜消息的 COS 签名 URL 可能仍有效）
     * 3. URL 失败 → 简单路径最后尝试（handlePreviewError 降级）
     * 文件树不自动展开（对齐 webim）；用户手动打开时高亮选中该文件
     */
    setPreviewFile: async (info: { name: string; url: string }, keepDirState = false) => {
        const fileName = info.name.split('/').pop() || info.name;
        lastViewedFileName.value = fileName;

        if (!keepDirState) {
            // 面板由"查看"新打开 → 纯预览模式（对齐 webim：不展开文件树）
            dirVisible.value = false;
        } else if (dirVisible.value) {
            // 文档列表已打开 → 保持打开不关闭，并高亮选中该文件（对齐 webim 选中态）
            fileDirRef.value?.locateAndActivate(fileName);
        }

        // 优先深度搜索真实路径（fetchFile 可靠链路），URL 作为回退
        await locateAndPreview(fileName, info.url);
    },
    /**
     * 重置为文档列表初始状态（清空预览文件，显示文档列表）
     */
    resetToList: () => {
        previewFilePath.value = '';
        previewFileUrl.value = '';
        previewDisplayName.value = '';
        dirVisible.value = true;
    },
});
</script>

<template>
    <div v-if="visible" class="file-preview-layout" :class="{ 'file-preview-layout--mobile': isMobileView }">
        <!-- 可拖拽分割线（移动端隐藏） -->
        <div v-if="!isMobileView" class="resize-divider" @mousedown="onResizeStart">
            <div class="resize-divider__line"></div>
        </div>
        <!-- 文档预览面板（移动端占满宽度） -->
        <div class="file-preview-panel" :style="isMobileView ? undefined : { width: previewPanelWidth + 'px' }">
            <div class="file-preview-panel__body" :class="{ 'has-preview': !!previewFilePath || !!previewFileUrl }">
                <!-- 桌面端：内嵌文档列表列 -->
                <FileDir
                    v-if="!isMobileView && dirVisible"
                    ref="fileDirRef"
                    :conversation-id="conversationId"
                    class="file-preview-panel__dir"
                    :application-id="applicationId"
                    :workspace-id="workspaceId"
                    :doc-list-text="i18n.docList"
                    :refresh-text="i18n.refresh"
                    :download-text="i18n.download"
                    :download-started-text="i18n.downloadStarted"
                    :loading-text="i18n.loading"
                    :empty-text="i18n.emptyFile"
                    @select="handleFileDirSelect"
                    @close="handleCloseDir"                    
                />
                <!-- 移动端：文档列表抽屉式弹出（对齐左侧菜单 TDrawer overlay 形式） -->
                <TDrawer
                    v-if="isMobileView"
                    drawer-class-name="file-dir-mobile-drawer"
                    :visible="dirVisible"
                    placement="left"
                    mode="overlay"
                    :show-overlay="true"
                    show-in-attached-element
                    size="260px"
                    :header="false"
                    :footer="false"
                    @close="dirVisible = false"
                >
                    <FileDir
                        ref="fileDirRef"
                        :conversation-id="conversationId"
                        :application-id="applicationId"
                        :workspace-id="workspaceId"
                        :doc-list-text="i18n.docList"
                        :refresh-text="i18n.refresh"
                        :download-text="i18n.download"
                        :download-started-text="i18n.downloadStarted"
                        :loading-text="i18n.loading"
                        :empty-text="i18n.emptyFile"
                        @select="handleFileDirSelect"
                        @close="dirVisible = false"
                    />
                </TDrawer>
                <!-- 文件预览 -->
                <div v-if="previewFilePath || previewFileUrl || locating" class="file-preview-panel__preview" :class="{ 'file-preview-panel__preview--full': !dirVisible || isMobileView }">
                    <!-- 预览标题栏 -->
                    <div class="file-preview-panel__preview-header">
                        <span class="file-preview-panel__toggle-dir" @click="toggleDirVisible" :title="dirVisible ? i18n.hideDocList : i18n.showDocList">
                            <CustomizedIcon remote size="xs" :showHoverBg="false"  name="chart_structure_line" :theme="theme"/>
                        </span>
                        <span class="file-preview-panel__preview-title">{{ previewFileName }}</span>
                        <span class="file-preview-panel__close" @click="handleClosePreview">
                            <CustomizedIcon remote size="xs" :showHoverBg="false"  name="basic_close_line" :theme="theme"/>
                        </span>
                    </div>
                    <!-- 定位中：显示 loading（对齐 webim，避免深度搜索期间白屏） -->
                    <div v-if="locating" class="file-preview-panel__locating">
                        <div class="file-preview-panel__locating-spinner"></div>
                        <p class="file-preview-panel__locating-text">{{ i18n.loading }}</p>
                    </div>
                    <FilePreview
                        v-else
                        class="file-preview-panel__preview-content"
                        :file-path="previewFilePath"
                        :file-url="previewFileUrl"
                        :file-name="previewDisplayName"
                        :application-id="applicationId"
                        :workspace-id="workspaceId"
                        :loading-text="i18n.loading"
                        :loading-preview-text="i18n.loadingPreview"
                        :preview-failed-text="i18n.previewFailed"
                        :retry-text="i18n.retry"
                        :unsupported-text="i18n.unsupported"
                        @error="handlePreviewError"
                    />
                </div>
            </div>
        </div>
    </div>
</template>

<style scoped>
.file-preview-layout {
    display: flex;
    height: 100%;
    flex-shrink: 0;
}

.file-preview-panel {
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--td-bg-color-container, #fff);
    flex-shrink: 0;
    /* 视口窄于面板宽度时（移动端或 isMobile 误判）按容器收缩，不撑出横向滚动 */
    max-width: 100%;
}

.resize-divider {
    width: 1px;
    height: 100%;
    cursor: col-resize;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    position: relative;
    z-index: 10;
}

.resize-divider:hover .resize-divider__line,
.resize-divider:active .resize-divider__line {
    background-color: var(--td-brand-color, #0052d9);
}

.resize-divider__line {
    width: 1px;
    height: 100%;
    background-color: var(--td-border-level-1-color, #e7e7e7);
    transition: background-color 0.2s;
}

.file-preview-panel__body {
    display: flex;
    flex: 1;
    overflow: hidden;
}

.file-preview-panel__dir {
    flex: 1;
    min-width: 150px;
}

/* 有文件预览时，dir 限制最大 300px，默认 50% */
.has-preview .file-preview-panel__dir {
    flex: none;
    width: 50%;
    max-width: 300px;
}

.file-preview-panel__preview {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    /* 预览区整体不横向溢出：标题栏（含关闭按钮）固定，不随内容滚动 */
    overflow: hidden;
}

/* 无目录列表时预览区占满宽度 */
.file-preview-panel__preview--full {
    width: 100%;
}

.file-preview-panel__preview-header {
    display: flex;
    align-items: center;
    padding: var(--td-size-5) var(--td-size-6);
    border-bottom: 1px solid var(--td-border-level-1-color, #e7e7e7);
    flex-shrink: 0;
    gap: var(--td-size-2);
    line-height: 31px;
}

.file-preview-panel__toggle-dir {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--td-size-2);
    border-radius: var(--td-radius-small);
    cursor: pointer;
    font-size: var(--td-font-size-body-large);
    color: var(--td-text-color-secondary, #666);
    transition: background-color 0.2s, color 0.2s;
    flex-shrink: 0;
}

.file-preview-panel__toggle-dir:hover {
    background-color: var(--td-bg-color-container-hover, #f3f3f3);
    color: var(--td-text-color-primary);
}

.file-preview-panel__preview-title {
    flex: 1;
    font-size: var(--td-font-size-body-medium);
    font-weight: 600;
    color: var(--td-text-color-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.file-preview-panel__close {
    cursor: pointer;
    font-size: var(--td-font-size-body-large);
    color: var(--td-text-color-secondary);
    line-height: 1;
    padding: var(--td-size-2);
    border-radius: var(--td-radius-small);
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background-color 0.2s, color 0.2s;
    flex-shrink: 0;
}

.file-preview-panel__close:hover {
    background-color: var(--td-bg-color-container-hover, #f3f3f3);
    color: var(--td-text-color-primary);
}

.file-preview-panel__preview-content {
    flex: 1;
    min-height: 0;
    /* 内容区独立滚动（内容超宽时仅此区域滚动，标题栏不受影响） */
    overflow: auto;
}

/* ── 定位中 loading（对齐 webim workspace/loading） ── */
.file-preview-panel__locating {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--td-size-4);
}

.file-preview-panel__locating-spinner {
    width: 28px;
    height: 28px;
    border: 3px solid var(--td-brand-color-light, #bbd3fb);
    border-top-color: var(--td-brand-color, #0052d9);
    border-radius: var(--td-radius-circle);
    animation: file-preview-locating-spin 0.8s linear infinite;
}

@keyframes file-preview-locating-spin {
    to { transform: rotate(360deg); }
}

.file-preview-panel__locating-text {
    font-size: var(--td-font-size-body-small);
    color: var(--td-text-color-secondary);
}

/* ── 移动端：预览面板全屏覆盖 ──
 * FilePreviewLayout 是 .content（flex row）的直接子项，若按流式布局参与排列，
 * 宽度会与聊天区（.main-area flex:1）叠加导致 .content 溢出、页面横向滚动；
 * 改为 absolute 覆盖（对齐 cron-task-overlay），脱离 flex 流即可彻底避免横向滚动 */
.file-preview-layout--mobile {
    position: absolute;
    /* 不用 inset 简写：旧版 WebView（微信 X5 等）不支持会导致 absolute 定位塌陷 */
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 10;
    background: var(--td-bg-color-container);
}

.file-preview-layout--mobile .file-preview-panel {
    width: 100%;
    min-width: 0;
}

/* 抽屉内容：去掉内边距让 FileDir 撑满 */
.file-preview-layout--mobile :deep(.file-dir-mobile-drawer .t-drawer__body) {
    padding: 0;
}

/* 抽屉样式对齐菜单抽屉（SideLayout）：无阴影、page 背景 + 右侧 1px 分隔线、固定 260px 宽 */
.file-preview-layout--mobile :deep(.file-dir-mobile-drawer .t-drawer__content-wrapper) {
    box-shadow: none;
    background-color: var(--td-bg-color-page);
    border-right: 1px solid var(--td-component-stroke);
}

/* FileDir 自带的右边框与抽屉分隔线重复，抽屉内去掉；背景对齐菜单的 page 色系 */
.file-preview-layout--mobile :deep(.file-dir-wrapper) {
    border-right: none;
    background: var(--td-bg-color-page);
}

/* 抽屉遮罩对齐菜单抽屉的毛玻璃形态（Index.vue .mobile-overlay） */
.file-preview-layout--mobile :deep(.file-dir-mobile-drawer .t-drawer__mask) {
    background-color: var(--td-mask-disabled);
    backdrop-filter: blur(4px);
    -webkit-backdrop-filter: blur(4px);
}

/* FileDir 标题栏下边框在抽屉内去掉（菜单抽屉头部无边框线） */
.file-preview-layout--mobile :deep(.file-dir-header) {
    border-bottom: none;
}
</style>
