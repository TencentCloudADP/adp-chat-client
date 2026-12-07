<template>
    <div class="cron-push-channel">
        <div class="cron-push-channel__label">
            {{ i18n.pushLabel }}
            <span class="cron-push-channel__required">*</span>
        </div>

        <t-radio-group v-model="channel" class="cron-push-channel__radio-group" @change="onChannelChange">
            <t-radio :value="TimerPushChannel.NONE">{{ i18n.pushNone }}</t-radio>
            <t-radio
                :value="TimerPushChannel.WECOM_BOT"
                :disabled="isChannelDisabled(TimerPushChannel.WECOM_BOT)"
            >
                <span class="cron-push-channel__radio-content">
                    {{ i18n.pushWecomBot }}
                    <!-- 未配置渠道：文字旁给设置入口（对齐 webim push-channel__setting-icon） -->
                    <span
                        v-if="isChannelDisabled(TimerPushChannel.WECOM_BOT)"
                        class="cron-push-channel__setting-icon"
                        :title="i18n.channelSettingTip"
                        @click.stop="openChannelSetting"
                    >
                        <CustomizedIcon remote size="xs" :showHoverBg="false" name="basic_setting_line" />
                    </span>
                </span>
            </t-radio>
            <t-radio
                :value="TimerPushChannel.WECHAT"
                :disabled="isChannelDisabled(TimerPushChannel.WECHAT)"
            >
                <span class="cron-push-channel__radio-content">
                    {{ i18n.pushWechat }}
                    <!-- 未配置渠道：文字旁给设置入口（对齐 webim push-channel__setting-icon） -->
                    <span
                        v-if="isChannelDisabled(TimerPushChannel.WECHAT)"
                        class="cron-push-channel__setting-icon"
                        :title="i18n.channelSettingTip"
                        @click.stop="openChannelSetting"
                    >
                        <CustomizedIcon remote size="xs" :showHoverBg="false" name="basic_setting_line" />
                    </span>
                </span>
            </t-radio>
            <t-radio
                :value="TimerPushChannel.DINGTALK"
                :disabled="isChannelDisabled(TimerPushChannel.DINGTALK)"
            >
                <span class="cron-push-channel__radio-content">
                    {{ i18n.pushDingTalk }}
                    <!-- 未配置渠道：文字旁给设置入口（对齐 webim push-channel__setting-icon） -->
                    <span
                        v-if="isChannelDisabled(TimerPushChannel.DINGTALK)"
                        class="cron-push-channel__setting-icon"
                        :title="i18n.channelSettingTip"
                        @click.stop="openChannelSetting"
                    >
                        <CustomizedIcon remote size="xs" :showHoverBg="false" name="basic_setting_line" />
                    </span>
                </span>
            </t-radio>
            <t-radio
                :value="TimerPushChannel.LARK"
                :disabled="isChannelDisabled(TimerPushChannel.LARK)"
            >
                <span class="cron-push-channel__radio-content">
                    {{ i18n.pushLark }}
                    <!-- 未配置渠道：文字旁给设置入口（对齐 webim push-channel__setting-icon） -->
                    <span
                        v-if="isChannelDisabled(TimerPushChannel.LARK)"
                        class="cron-push-channel__setting-icon"
                        :title="i18n.channelSettingTip"
                        @click.stop="openChannelSetting"
                    >
                        <CustomizedIcon remote size="xs" :showHoverBg="false" name="basic_setting_line" />
                    </span>
                </span>
            </t-radio>
            <span v-if="channelListLoading && !channelListLoaded" class="cron-push-channel__loading">
                <t-loading size="small" />
            </span>
        </t-radio-group>

        <!-- 选中具体渠道后展示"选择会话"下拉 -->
        <div v-if="channel !== TimerPushChannel.NONE" class="cron-push-channel__extra">
            <div class="cron-push-channel__target-row">
                <t-select
                    v-model="targetId"
                    :options="targetOptions"
                    :loading="conversationLoading"
                    :disabled="isChannelDisabled(channel)"
                    :placeholder="conversationLoading ? i18n.conversationLoading : i18n.conversationPlaceholder"
                    :empty="conversationEmptyText"
                    filterable
                    clearable
                    class="cron-push-channel__target-select"
                />
                <!-- 刷新入口：强制重拉当前渠道会话（对齐 webim 选择框右侧刷新图标） -->
                <span
                    class="cron-push-channel__refresh"
                    :class="{ 'cron-push-channel__refresh--disabled': conversationLoading }"
                    :title="i18n.refresh"
                    @click="refreshConversations"
                >
                    <CustomizedIcon
                        remote
                        size="xs"
                        :showHoverBg="false"
                        name="basic_refresh_line"
                        :class="{ 'icon-spinning': conversationLoading }"
                    />
                </span>
            </div>
        </div>
        <!-- 渠道设置弹窗（点击未配置渠道旁的设置图标打开） -->
        <ChannelSettingsDialog
            :model-value="showChannelSetting"
            :application-id="applicationId"
            :user-id="userId"
            :agent-id="agentId"
            :language="language"
            @update:model-value="(v: boolean) => { showChannelSetting = v; }"
        />
    </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import {
    RadioGroup as TRadioGroup,
    Radio as TRadio,
    Select as TSelect,
    Loading as TLoading,
} from 'tdesign-vue-next';
import type { CronTaskI18n, TimerPushChannelValue } from '../../../model/cronTask';
import {
    getCronTaskI18nByLanguage,
    TimerPushChannel,
} from '../../../model/cronTask';
import CustomizedIcon from '../../CustomizedIcon.vue';
import ChannelSettingsDialog from '../../Channel/ChannelSettingsDialog.vue';
import {
    describeChannelList,
    ChannelType,
    ClawChannelStatus,
    normalizeChannelUserId,
    type ChannelItem,
} from '../../../service/channelApi';
import { describeConversationList, type CapiConversationItem } from '../../../service/api';

/**
 * 定时任务推送渠道选择器
 *
 * 对齐 smart-webim `push-channel.vue`：
 *   - Radio 三选一：不推送 / 企微智能机器人 / 微信
 *   - 未在已配置渠道列表中的选项自动禁用（对齐 webim availableChannels 逻辑）
 *   - 选中具体渠道后展示"选择会话"下拉
 *
 * 数据链路（tcadp 走 CAPI，无 webim 的企业助手 API）：
 *   1. describeChannelList({ applicationId }) → 找到 channelType 对应的渠道
 *   2. 从 channel 中取 channelId + spec.UserAgent.{UserId, AgentId}
 *   3. describeConversationList({ AppId, UserId, AgentId, ChannelId, Type:5 })
 *      → 完整参数对齐右侧「渠道对话记录」面板（ChannelConversationPanel），
 *        缺少 ChannelId 时企微渠道会话会返空
 *
 * 协议映射（proto TimerPushChannel ↔ ChannelType）：
 *   - WECOM_BOT (3)  ↔ WECOM_ROBOT_WS (10014)
 *   - WECHAT   (2)  ↔ WECHAT_CLAWBOT  (10015)
 *   - DINGTALK (5)  ↔ DINGTALK       (10013)  // TODO(proto): 枚举值自约定，待 proto 定义后对齐
 *   - LARK     (6)  ↔ LARK           (10016)  // TODO(proto): 同上
 *
 * ⚠️ 关于 PushTargetType：
 *   proto 中 push_target_type 由 push_channel 语义唯一决定
 *   （WECHAT→USER=1, WECOM_BOT→CHAT=2, WECOM_WEBHOOK→UNSPECIFIED=0）。
 *   映射逻辑集中在 CreateTaskDialog `_resolvePushTargetType`，
 *   本组件仅负责收集 channel + targetId，不参与 targetType 计算。
 */
export interface Props {
    /** 应用 ID：拉取渠道列表和会话列表都需要 */
    applicationId: string;
    /**
     * 当前用户的渠道归属用户 ID（chatclient_ 派生 ID，与渠道 spec.UserAgent.UserId 一致）。
     * 传入后渠道匹配/会话拉取严格限定到当前用户，避免误取同应用下其他用户的同名渠道。
     */
    userId?: string;
    /** C 端 claw agent 运行态 ID（渠道列表/渠道设置按 AgentId 过滤，与远程终端渠道设置口径一致） */
    agentId?: string;
    language?: string;
    i18n?: Partial<CronTaskI18n>;
}

const props = withDefaults(defineProps<Props>(), {
    applicationId: '',
    userId: '',
    agentId: '',
    language: 'zh-CN',
    i18n: () => ({}),
});

const emit = defineEmits<{
    (e: 'change'): void;
}>();

const i18n = computed<Required<CronTaskI18n>>(() => ({
    ...getCronTaskI18nByLanguage(props.language),
    ...props.i18n,
}));

// ============================================================
// 状态
// ============================================================
const channel = ref<TimerPushChannelValue>(TimerPushChannel.NONE);
const targetId = ref<string>('');
/** 编辑回填期间抑制 change 冒泡，避免触发父级滚动到底 */
const isFilling = ref(false);

/** 已加载的渠道列表（挂载时立即拉一次，用于禁用判断 & 拉会话） */
const channelList = ref<ChannelItem[]>([]);
const channelListLoaded = ref(false);
const channelListLoading = ref(false);

/**
 * 按渠道类型缓存会话列表
 * key = TimerPushChannelValue（2/3），value = { list, loading, loaded }
 */
interface ConvEntry {
    list: CapiConversationItem[];
    loading: boolean;
    loaded: boolean;
}
const conversationsByChannel = ref<Record<number, ConvEntry>>({});

// ============================================================
// 派生
// ============================================================
const currentEntry = computed<ConvEntry | null>(() => conversationsByChannel.value[channel.value] || null);
const conversationLoading = computed(() => !!(currentEntry.value && currentEntry.value.loading));

/** 各推送渠道对应的 i18n 名称 key（用于空态文案动态替换） */
const channelNameByPushChannel = computed<Record<number, string>>(() => ({
    [TimerPushChannel.WECOM_BOT]: i18n.value.pushWecomBot,
    [TimerPushChannel.WECHAT]: i18n.value.pushWechat,
    [TimerPushChannel.DINGTALK]: i18n.value.pushDingTalk,
    [TimerPushChannel.LARK]: i18n.value.pushLark,
}));

/** 空态文案：对齐 webim no-data 引导文案，{channel} 动态替换为当前所选渠道名 */
const conversationEmptyText = computed(() => {
    const channelName = channelNameByPushChannel.value[channel.value] || '';
    return i18n.value.conversationEmpty.split('{channel}').join(channelName);
});
const targetOptions = computed(() => {
    const list = currentEntry.value ? currentEntry.value.list : [];
    // 按 UpdateTime 倒序
    return [...list]
        .sort((a, b) => Number(b.UpdateTime || 0) - Number(a.UpdateTime || 0))
        .map((item) => ({
            label: item.Title || item.ConversationId || i18n.value.conversationPlaceholder,
            value: item.ConversationId,
        }));
});

// ============================================================
// 辅助：proto TimerPushChannel → 渠道 ChannelType
// ============================================================
function _pushChannelToChannelType(pc: TimerPushChannelValue): number {
    if (pc === TimerPushChannel.WECOM_BOT) return ChannelType.WECOM_ROBOT_WS;
    if (pc === TimerPushChannel.WECHAT) return ChannelType.WECHAT_CLAWBOT;
    if (pc === TimerPushChannel.DINGTALK) return ChannelType.DINGTALK;
    if (pc === TimerPushChannel.LARK) return ChannelType.LARK;
    return 0;
}

/**
 * 渠道是否归属当前用户（spec.UserAgent.UserId 匹配）。
 * userId 为空（外部未传）时不做过滤，保持旧行为；
 * 传入后严格匹配，避免误取同应用下其他用户配置的同名渠道。
 */
function _isCurrentUserChannel(c: ChannelItem): boolean {
    if (!props.userId) return true;
    // 归一化比较：兼容历史双前缀（chatclient_chatclient_x）存量渠道数据
    return normalizeChannelUserId(c.spec?.UserAgent?.UserId || '') === normalizeChannelUserId(props.userId);
}

/** 从已加载渠道列表中找可用（连接成功）的渠道（限定当前用户） */
function _findChannel(pc: TimerPushChannelValue): ChannelItem | null {
    const chType = _pushChannelToChannelType(pc);
    if (!chType) return null;
    // 优先取已成功连接的渠道；找不到再退回类型匹配的第一条
    const matched = channelList.value.filter(
        (c) => c.channelType === chType && _isCurrentUserChannel(c),
    );
    if (matched.length === 0) return null;
    const active = matched.find((c) => c.connectStatus === ClawChannelStatus.SUCCESS);
    return active || matched[0] || null;
}

/**
 * 未配置（当前用户渠道列表中无该类型）或已失效（连接状态 FAIL）→ 禁用。
 * 判定口径：
 *   - 只要存在一个未失效（SUCCESS / 建连中 INIT）渠道即可启用——
 *     配置完成关闭弹窗后立即可选，无需等待建连落定；
 *   - 该类型下全部渠道连接失败（FAIL）视为失效，禁用并展示设置入口引导重新配置；
 *   - 不依赖列表加载标记（列表为空时自然全部禁用）。
 */
function isChannelDisabled(pc: TimerPushChannelValue): boolean {
    const chType = _pushChannelToChannelType(pc);
    if (!chType) return true;
    return !channelList.value.some(
        (c) => c.channelType === chType
            && _isCurrentUserChannel(c)
            && c.connectStatus !== ClawChannelStatus.FAIL,
    );
}

// ============================================================
// 拉取
// ============================================================

/**
 * 拉一次渠道列表（幂等，多次调用只请求一次）
 * @param force 强制重拉：跳过 loaded 守卫（渠道配置变更后刷新场景使用）
 */
async function ensureChannelList(force = false): Promise<void> {
    if (channelListLoading.value) return;
    if (!force && channelListLoaded.value) return;
    if (!props.applicationId) return;
    channelListLoading.value = true;
    try {
        const { channelList: list } = await describeChannelList({
            applicationId: props.applicationId,
            pageNumber: 1,
            pageSize: 100,
            // proto FilterList 支持 UserId 维度：限定当前用户渠道，避免拉到全应用数据
            // （客户端 _isCurrentUserChannel 仍作为兜底保留）
            filterList: props.userId
                ? [{ Name: 'UserId', ValueList: [props.userId], Operator: 0 }]
                : undefined,
            // 与远程终端渠道设置（ChannelSettingsDialog）同口径：按 AgentId 过滤
            agentId: props.agentId || undefined,
        });
        channelList.value = list || [];
        channelListLoaded.value = true;
    } catch (e) {
        console.error('[PushChannel] describeChannelList failed:', e);
        channelList.value = [];
        // 不置 loaded=true，允许下次重试
    } finally {
        channelListLoading.value = false;
    }
}

/**
 * 按需拉指定 TimerPushChannel 下的会话列表（带缓存）
 * 参数完全对齐右侧渠道对话面板（ChannelConversationPanel）：
 *   AppId + UserId + AgentId + ChannelId + Type=5
 * 缺 ChannelId 会导致企微渠道会话拉不到
 */
async function ensureConversations(pc: TimerPushChannelValue, force = false): Promise<void> {
    if (!pc || pc === TimerPushChannel.NONE) return;
    const cached = conversationsByChannel.value[pc];
    if (!force && cached && (cached.loaded || cached.loading)) return;

    // 标记 loading
    conversationsByChannel.value = {
        ...conversationsByChannel.value,
        [pc]: {
            list: cached ? cached.list : [],
            loading: true,
            loaded: false,
        },
    };

    // 先确保渠道列表已加载
    await ensureChannelList();

    const matched = _findChannel(pc);
    if (!matched) {
        // 该渠道未配置，直接置空
        conversationsByChannel.value = {
            ...conversationsByChannel.value,
            [pc]: { list: [], loading: false, loaded: true },
        };
        return;
    }

    const userId = matched.spec?.UserAgent?.UserId || '';
    const agentId = matched.spec?.UserAgent?.AgentId || '';
    const channelIdStr = matched.channelId ? String(matched.channelId) : '';

    try {
        const { conversations } = await describeConversationList(
            {
                Type: 5,
                AppId: props.applicationId,
                UserId: userId || undefined,
                AgentId: agentId || undefined,
                // ChannelId 是企微渠道会话过滤的关键字段（对齐 ChannelConversationPanel）
                ChannelId: channelIdStr || undefined,
                Offset: 0,
                Limit: 50,
            },
            props.applicationId,
        );
        conversationsByChannel.value = {
            ...conversationsByChannel.value,
            [pc]: { list: conversations || [], loading: false, loaded: true },
        };
    } catch (e) {
        console.error('[PushChannel] describeConversationList failed:', { pc, error: e });
        conversationsByChannel.value = {
            ...conversationsByChannel.value,
            [pc]: { list: [], loading: false, loaded: true },
        };
    }
}

// ============================================================
// 交互
// ============================================================

function onChannelChange() {
    // 编辑回填期间不清空、不冒泡
    if (!isFilling.value) {
        targetId.value = '';
        emit('change');
    }
    if (channel.value !== TimerPushChannel.NONE) {
        ensureConversations(channel.value);
    }
}

// ---- 渠道设置入口（对齐 webim：未配置渠道选项旁的设置图标） ----
const showChannelSetting = ref(false);

function openChannelSetting(): void {
    showChannelSetting.value = true;
}

// 渠道设置弹窗关闭后刷新渠道列表与会话缓存（对齐 webim showChannelSetting watcher）
watch(showChannelSetting, (val) => {
    if (!val) {
        reloadChannels();
    }
});

/** 强制刷新当前选中渠道的会话列表（对齐 webim refreshConversations） */
function refreshConversations(): void {
    if (conversationLoading.value) return;
    if (channel.value !== TimerPushChannel.NONE) {
        ensureConversations(channel.value, true);
    }
}

/**
 * 渠道配置变更后（如渠道设置弹窗关闭）刷新渠道列表与会话缓存。
 * 对齐 webim：渠道设置弹窗关闭后重新 fetchChannelList（无 loaded 守卫，真正刷新）。
 * 由父组件通过 ref 调用。
 */
async function reloadChannels(): Promise<void> {
    channelListLoaded.value = false;
    // 渠道可能重建（ChannelId 变化），旧会话缓存一并失效
    conversationsByChannel.value = {};
    await ensureChannelList(true);
    if (channel.value !== TimerPushChannel.NONE) {
        ensureConversations(channel.value, true);
    }
}

/**
 * 应用 ID 变化时清空所有缓存
 * （不同应用有不同的渠道 / 用户 / 会话，防止串态）
 */
watch(
    () => props.applicationId,
    (id) => {
        channelList.value = [];
        channelListLoaded.value = false;
        channelListLoading.value = false;
        conversationsByChannel.value = {};
        if (id) ensureChannelList();
    },
    { immediate: true },
);

// ============================================================
// 对外方法
// ============================================================

function validate(): { valid: boolean; message?: string } {
    if (channel.value !== TimerPushChannel.NONE) {
        if (!targetId.value || !String(targetId.value).trim()) {
            return { valid: false, message: i18n.value.conversationRequired };
        }
    }
    return { valid: true };
}

/**
 * 获取表单数据（对齐 proto TimerPushConfig 字段）
 * - channel: push_channel
 * - targetId: push_target_id（会话 ID）
 *
 * ⚠️ 本组件不输出 targetType：proto 中 push_target_type 由 channel 语义唯一决定，
 *    统一在 CreateTaskDialog `_resolvePushTargetType` 中按 channel 映射后提交，
 *    避免本组件与调用方各自维护一份映射造成漂移。
 */
function getFormData(): {
    channel: TimerPushChannelValue;
    targetId: string;
} {
    const isReal = channel.value !== TimerPushChannel.NONE;
    return {
        channel: channel.value,
        targetId: isReal ? String(targetId.value || '').trim() : '',
    };
}

/**
 * 编辑回填：兼容新老字段
 *   - 新协议：PushChannel / PushTargetId / PushTargetType
 *   - 旧 snake_case：push_channel / push_target_id / push_target_type
 *   - 旧结构（本前端曾用）：Channel + WecomBot.WebhookUrl（无会话概念，只还原 channel）
 */
function setFormData(config: any) {
    isFilling.value = true;
    try {
        if (!config || typeof config !== 'object') {
            channel.value = TimerPushChannel.NONE;
            targetId.value = '';
            return;
        }
        const ch =
            config.PushChannel ??
            config.push_channel ??
            config.Channel ??
            config.channel;
        if (typeof ch === 'number') {
            channel.value = ch as TimerPushChannelValue;
        } else {
            channel.value = TimerPushChannel.NONE;
        }

        const tid =
            config.PushTargetId ??
            config.push_target_id ??
            '';
        targetId.value = String(tid || '');

        // 选中具体渠道时拉一次会话列表，保证下拉能展示 label
        if (channel.value !== TimerPushChannel.NONE) {
            ensureConversations(channel.value);
        }
    } finally {
        // 等 v-model 联动事件触发完毕再解锁
        setTimeout(() => {
            isFilling.value = false;
        }, 0);
    }
}

function resetForm() {
    isFilling.value = true;
    channel.value = TimerPushChannel.NONE;
    targetId.value = '';
    setTimeout(() => {
        isFilling.value = false;
    }, 0);
}

defineExpose({ validate, getFormData, setFormData, resetForm, reloadChannels });
</script>

<style scoped>
.cron-push-channel {
    display: flex;
    flex-direction: column;
    gap: var(--td-size-4);
}

.cron-push-channel__label {
    font-size: var(--td-font-size-body-medium);
    font-weight: 500;
    color: var(--td-text-color-primary);
    line-height: var(--td-line-height-body-medium);
}

.cron-push-channel__required {
    color: var(--td-error-color);
    margin-left: var(--td-size-1);
}

.cron-push-channel__radio-group {
    display: flex;
    align-items: center;
    /* 5 个渠道选项单行放下且不超出弹窗：缩小间距、禁止换行、压缩 radio 默认右侧外边距 */
    gap: var(--td-size-2);
    flex-wrap: nowrap;
    white-space: nowrap;
}

.cron-push-channel__radio-group :deep(.t-radio) {
    margin-right: 16px;
}

.cron-push-channel__radio-group :deep(.t-radio__label) {
    margin-left: var(--td-size-2);
}

.cron-push-channel__loading {
    display: inline-flex;
    align-items: center;
}

.cron-push-channel__extra {
    margin-top: var(--td-size-2);
    padding: var(--td-size-4);
    background: var(--td-bg-color-container-hover);
    border-radius: var(--td-radius-medium);
}

/* 选择框 + 右侧刷新图标同行排列（对齐 webim target-row） */
.cron-push-channel__target-row {
    display: flex;
    align-items: center;
}

.cron-push-channel__target-select {
    flex: 1;
    min-width: 0;
    width: 100%;
}

/* 禁用渠道选项旁的设置入口图标（对齐 webim push-channel__setting-icon） */
.cron-push-channel__radio-content {
    display: inline-flex;
    align-items: center;
    gap: var(--td-size-1);
}

.cron-push-channel__setting-icon {
    display: inline-flex;
    align-items: center;
    cursor: pointer;
    color: rgba(0, 1, 10, 0.45);
    transition: color 0.15s ease;
}

.cron-push-channel__setting-icon:hover {
    color: var(--td-brand-color);
}

.cron-push-channel__refresh {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-left: var(--td-size-3);
    cursor: pointer;
    color: rgba(0, 1, 10, 0.45);
    transition: color 0.15s ease;
}

.cron-push-channel__refresh:hover {
    color: var(--td-brand-color);
}

.cron-push-channel__refresh--disabled {
    pointer-events: none;
    opacity: 0.6;
}

.icon-spinning {
    animation: push-channel-refresh-spin 0.8s linear infinite;
}

@keyframes push-channel-refresh-spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
}
</style>
