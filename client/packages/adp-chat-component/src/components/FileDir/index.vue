<template>
    <div class="file-dir-wrapper">
        <div class="file-dir-header">
            <span class="file-dir-title">{{ docListText }}</span>
            <div class="file-dir-actions">
                <span class="file-dir-action" :title="refreshText" @click="handleRefresh">
                    <CustomizedIcon remote size="xs" :showHoverBg="false" :class="{ 'icon-spinning': refreshing }" name="basic_refresh_line" :theme="theme"/>
                </span>
                <span class="file-dir-action " @click="emit('close')">
                    <CustomizedIcon remote size="xs" :showHoverBg="false"  name="basic_close_line" :theme="theme"/>
                </span>
            </div>
        </div>
        <div class="file-dir-tree">
            <div v-if="loading" class="file-dir-loading">
                <t-icon name="loading" class="icon-spinning" />
                <span>{{ loadingText }}</span>
            </div>
            <t-tree
                v-else
                :data="treeData"
                hover
                :lazy="true"
                :load="loadChildren"
                activable
                :actived="activedValues"
                @active="handleTreeActive"
                :expand-on-click-node="true"
                :keys="treeKeys"
                @click="handleNodeClick"
            >
                <template #icon="{ node }">
                    <CustomizedIcon v-if="node.getChildren() && !node.expanded" remote name="arrow_up_small_line" :theme="theme" :showHoverBg="false" size="xs" class="tree-arrow tree-arrow--collapsed" />
                    <t-icon v-else-if="node.getChildren() && node.expanded && node.loading" name="loading" />
                    <CustomizedIcon v-else-if="node.getChildren() && node.expanded" remote name="arrow_up_small_line" :theme="theme" :showHoverBg="false" size="xs" class="tree-arrow tree-arrow--expanded" />
                    <CustomizedIcon v-else remote :name="getFileIconName(node.data?.entry?.name || '')" :theme="theme" nativeIcon :showHoverBg="false" size="xs" />
                </template>
                <template #operations="{ node }">
                    <span
                        v-if="!node.getChildren()"
                        class="file-download-btn"
                        :title="props.downloadText"
                        @click.stop="handleDownload(node)"
                    >
                        <CustomizedIcon remote name="basic_download2_line" :theme="theme" nativeIcon :showHoverBg="false" size="xs" />
                    </span>
                </template>
            </t-tree>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, watch, onBeforeUnmount } from 'vue';
import { Tree as TTree, Icon as TIcon, MessagePlugin } from 'tdesign-vue-next';
import { listDir, getFileDownloadUrl } from '../../service/api';
import CustomizedIcon from '../CustomizedIcon.vue';
import { getFileIconName } from '../../model/file';
import type { ThemeProps } from '../../model/type';
import { themePropsDefaults } from '../../model/type';
import type { DirEntry } from '../../service/api';

export interface Props extends ThemeProps {
    /** 应用 ID */
    applicationId?: string;
    /** 会话 ID */
    conversationId?: string;
    /** 由父组件统一获取并传入的 workspaceId */
    workspaceId?: string;
    /** 根路径 */
    rootPath?: string;
    /** 文档列表标题文本 */
    docListText?: string;
    /** 刷新按钮 title 文本 */
    refreshText?: string;
    /** 下载按钮 title 文本 */
    downloadText?: string;
    /** 开始下载提示文本（{name} 为文件名占位符） */
    downloadStartedText?: string;
    /** 加载中文本 */
    loadingText?: string;
}

const props = withDefaults(defineProps<Props>(), {
    ...themePropsDefaults,
    applicationId: '',
    conversationId: '',
    workspaceId: '',
    rootPath: '/workdir',
    docListText: '文档列表',
    refreshText: '刷新',
    downloadText: '下载',
    downloadStartedText: '开始下载: {name}',
    loadingText: '加载中...',
    emptyText: '暂无文件',
});

const emit = defineEmits<{
    /** 点击文件节点时触发 */
    (e: 'select', entry: DirEntry): void;
    /** 关闭面板 */
    (e: 'close'): void;
}>();

/** 树形数据节点接口 */
interface TreeNode {
    /** 节点唯一标识 */
    value: string;
    /** 显示名称 */
    label: string;
    /** 是否有子节点（true 表示为目录，需懒加载） */
    children?: TreeNode[] | boolean;
    /** 原始条目数据 */
    entry: DirEntry;
}

/** t-tree 的 keys 配置 */
const treeKeys = {
    value: 'value',
    label: 'label',
    children: 'children',
};

/** 树形数据 */
const treeData = ref<TreeNode[]>([]);

/** 根目录加载中状态（目录接口请求中 或 workspaceId 尚未就绪） */
const loading = ref(false);

/**
 * 将 DirEntry 转换为 TreeNode
 */
function entryToTreeNode(entry: DirEntry): TreeNode {
    return {
        value: entry.path,
        label: entry.name,
        // 如果是目录，children 设为 true 表示需要懒加载
        children: entry.type === 'FILE_TYPE_DIRECTORY' ? true : undefined,
        entry,
    };
}

/**
 * 加载目录内容
 */
async function fetchDirEntries(path: string): Promise<DirEntry[]> {
    if (!props.applicationId) return [];

    try {
        const response = await listDir(
            {
                app_id: props.applicationId,
                path,
                depth: 1,
                workspace_id: props.workspaceId,
            },
            props.applicationId
        );
        return response.entries || [];
    } catch (error) {
        console.error('[FileDir] 加载目录失败:', error);
        return [];
    }
}

/**
 * 懒加载子节点
 * Tree 组件展开一个 children 为 true 的节点时调用
 */
async function loadChildren(node: any): Promise<TreeNode[]> {
    const path = node.data?.value || node.value;
    const entries = await fetchDirEntries(path);
    return entries.map(entryToTreeNode);
}

/**
 * 节点点击事件
 */
function handleNodeClick({ node }: { node: any }) {
    const entry = node.data?.entry as DirEntry | undefined;
    if (entry && entry.type === 'FILE_TYPE_FILE') {
        emit('select', entry);
    }
}

/**
 * 初始化加载根目录
 */
async function initRootDir() {
    loading.value = true;
    try {
        const entries = await fetchDirEntries(props.rootPath);
        treeData.value = entries.map(entryToTreeNode);
        // 树数据就绪后消费挂起的高亮请求（locateAndActivate 在树未加载时挂起）
        tryActivate();
    } finally {
        loading.value = false;
    }
}

/** 刷新中状态 */
const refreshing = ref(false);

/** 待定位的文件名（外部 locateAndActivate 委托，树加载完成后消费） */
let pendingActivateName = '';

/** 深度搜索进行中的标记（避免重复请求） */
let deepLocating = false;

/** 树选中（激活）的节点值，对齐 webim 工作区文件选中态 */
const activedValues = ref<string[]>([]);

/**
 * 受控处理树激活：第二次点击已选中节点时 t-tree 会试图取消选中（返回空数组），
 * 此处忽略空选中保持原选中态（对齐 webim：选中文件不因重复点击而取消）
 */
function handleTreeActive(value: Array<string | number>) {
    if (!value || value.length === 0) return;
    activedValues.value = value as string[];
}

/**
 * 宽松匹配：精确名匹配失败时，按路径后缀匹配
 * （工具下发的 FileName 可能带路径前缀，如 workdir/报告.md）
 */
function matchEntry(entries: DirEntry[], name: string): DirEntry | undefined {
    // 1. 精确匹配文件名
    const exact = entries.find(e => e.type === 'FILE_TYPE_FILE' && e.name === name);
    if (exact) return exact;
    // 2. 路径后缀匹配（处理带路径前缀的 name）
    return entries.find(
        e => e.type === 'FILE_TYPE_FILE' && (e.path === name || e.path.endsWith('/' + name))
    );
}

/**
 * 树数据就绪后高亮选中目标文件（不触发 select/预览，
 * 预览已由 URL 直连模式独立完成）；根目录未命中时深度搜索
 */
function tryActivate() {
    if (!pendingActivateName) return;
    const name = pendingActivateName;
    pendingActivateName = '';
    const rootEntries = treeData.value.map(n => n.entry);
    const found = matchEntry(rootEntries, name);
    if (found) {
        activedValues.value = [found.path];
    } else {
        // 根目录未命中 → 深度搜索子目录
        activateDeep(name);
    }
}

/**
 * 深度搜索：listDir depth=5 拉取多层目录，按文件名匹配后设置选中高亮
 */
async function activateDeep(name: string) {
    if (deepLocating) return;
    if (!props.applicationId || !props.workspaceId) return;
    deepLocating = true;
    try {
        const response = await listDir(
            {
                app_id: props.applicationId,
                path: props.rootPath,
                depth: 5,
                workspace_id: props.workspaceId,
            },
            props.applicationId
        );
        const entries: DirEntry[] = response.entries || [];
        const found = matchEntry(entries, name);
        if (found) {
            activedValues.value = [found.path];
        } else {
            console.warn('[FileDir] 深度搜索未找到文件:', name, 'entries:', entries.length);
        }
    } catch (error) {
        console.warn('[FileDir] 深度搜索失败:', error);
    } finally {
        deepLocating = false;
    }
}

/** 刷新文件列表 */
async function handleRefresh() {
    if (refreshing.value) return;
    refreshing.value = true;
    try {
        await initRootDir();
    } finally {
        refreshing.value = false;
    }
}

/**
 * 下载文件
 * 使用同域代理 URL 直接触发浏览器下载，无跨域问题
 */
function handleDownload(node: any) {
    const entry = node.data?.entry as DirEntry | undefined;
    if (!entry || entry.type !== 'FILE_TYPE_FILE') return;

    const downloadUrl = getFileDownloadUrl(
        {
            app_id: props.applicationId,
            workspace_id: props.workspaceId,
            path: entry.path,
        },
        props.applicationId
    );

    // 通过创建隐藏的 <a> 标签触发浏览器下载
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = entry.name;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    MessagePlugin.success(props.downloadStartedText.replace('{name}', entry.name));
}

/** 等待 workspaceId 就绪的超时定时器 */
let loadingTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
/** loading 超时时间（毫秒） */
const LOADING_TIMEOUT = 4000;

function clearLoadingTimeout() {
    if (loadingTimeoutTimer) {
        clearTimeout(loadingTimeoutTimer);
        loadingTimeoutTimer = null;
    }
}

// 监听 workspaceId / applicationId 变化重新加载
watch(
    [() => props.workspaceId, () => props.applicationId],
    ([newWsId, newAppId]) => {
        clearLoadingTimeout();
        if (newAppId && newWsId) {
            initRootDir();
        } else {
            // workspaceId 尚未就绪，显示 loading 状态，但设置超时
            treeData.value = [];
            loading.value = true;
            loadingTimeoutTimer = setTimeout(() => {
                // 超时后仍未获取到 workspaceId，停止 loading 显示空列表
                if (loading.value) {
                    loading.value = false;
                    treeData.value = [];
                }
            }, LOADING_TIMEOUT);
        }
    },
    { immediate: true }
);

onBeforeUnmount(() => {
    clearLoadingTimeout();
});

defineExpose({
    /**
     * 外部委托高亮选中文件（对齐 webim 工作区选中态，不触发预览）：
     * - 树已加载 → 立即匹配（根目录 → 深度搜索子目录）并设置选中
     * - 树未加载 → 挂起，等 initRootDir 完成后自动消费
     */
    locateAndActivate: (name: string) => {
        if (!name) return;
        pendingActivateName = name;
        if (!loading.value && treeData.value.length > 0) {
            tryActivate();
        }
    },
});
</script>

<style scoped>
.file-dir-wrapper {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-right: 1px solid var(--td-border-level-1-color);
    background: var(--td-bg-color-container);
}

.file-dir-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--td-comp-paddingTB-m) var(--td-comp-paddingLR-l);
    border-bottom: 1px solid var(--td-border-level-1-color);
    flex-shrink: 0;
    line-height: 31px;
}

.file-dir-title {
    font-size: var(--td-font-size-body-medium);
    font-weight: 600;
    color: var(--td-text-color-primary);
}

.file-dir-actions {
    display: flex;
    align-items: center;
    gap: var(--td-comp-margin-xs);
}

.file-dir-action {
    cursor: pointer;
    color: var(--td-text-color-secondary);
    line-height: 1;
    display: flex;
    padding: var(--td-comp-paddingLR-xs);
    align-items: center;
    justify-content: center;
    transition: background-color 0.2s, color 0.2s;
}

.file-dir-action:hover {
    background-color: var(--td-bg-color-container-hover);
    color: var(--td-text-color-primary);
}

.icon-spinning {
    animation: spin 1s linear infinite;
}

@keyframes spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
}

.file-dir-tree {
    flex: 1;
    overflow-y: auto;
    padding: var(--td-comp-paddingTB-s) var(--td-comp-paddingLR-l);
}

.file-dir-loading {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--td-comp-margin-s);
    padding: var(--td-comp-paddingTB-xxl) 0;
    color: var(--td-text-color-secondary);
    font-size: var(--td-font-size-body-small);
}

/* 空状态：对齐 webim FileTree/EmptyData（占满、垂直居中的插画 + 灰字提示） */
.file-dir-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 100%;
    gap: var(--td-comp-margin-xl, 16px);
}

/* 插画尺寸由 CustomizedIcon size="120" 内联控制（优先级高于 scoped size-* 类） */
.file-dir-empty__text {
    margin: 0;
    font-size: var(--td-font-size-body-small, 13px);
    line-height: var(--td-line-height-body-small);
    color: var(--td-text-color-placeholder);
}

:deep(.t-tree__item) {
    cursor: pointer;
}

:deep(.t-tree__item:hover) {
    background-color: var(--td-bg-color-container-hover);
}

:deep(.t-tree__item.t-is-active) {
    background-color: var(--td-brand-color-light);
}
:deep(.t-tree--hoverable .t-tree__label:not(.t-is-active):not(.t-is-checked):hover) {
    background-color: transparent;
}
:deep(.t-tree__label) {
    font-size: var(--td-font-size-body-small);
    color: var(--td-text-color-primary);
}

.file-download-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--td-comp-size-xs);
    height: var(--td-comp-size-xs);
    border-radius: var(--td-radius-default);
    cursor: pointer;
    color: var(--td-text-color-secondary);
    font-size: var(--td-font-size-body-medium);
    transition: background-color 0.2s, color 0.2s;
    flex-shrink: 0;
}

.file-download-btn:hover {
    background-color: var(--td-bg-color-container-hover);
    color: var(--td-brand-color);
}

.tree-arrow {
    transition: transform 0.2s;
}

.tree-arrow--collapsed {
    transform: rotate(90deg);
}

.tree-arrow--expanded {
    transform: rotate(180deg);
}

.file-download-btn.is-loading {
    pointer-events: none;
    color: var(--td-brand-color);
}
</style>
