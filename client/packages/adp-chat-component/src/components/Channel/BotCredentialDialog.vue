<!--
  IM 机器人凭证配置弹窗（钉钉 / 飞书通用）
  @description
    对应 proto ChannelType：
      - 10013 钉钉智能机器人：spec.ding_talk.{app_key, app_secret}
      - 10016 飞书智能机器人：spec.lark.{app_id, app_secret}
    新建：调用 CreateChannel（scene=1，channel_config 为 DingTalk / Lark）
    重新配置：调用 ModifyChannel，UpdateMask 精确到凭证字段路径：
      - 钉钉：spec.ding_talk.app_key / spec.ding_talk.app_secret
      - 飞书：spec.lark.app_id / spec.lark.app_secret
    交互对齐 portal 的 BotCredentialDialog（主凭证 + 密钥两个必填字段）。
-->
<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import {
    Dialog as TDialog,
    Form as TForm,
    FormItem as TFormItem,
    Input as TInput,
    Button as TButton,
    MessagePlugin,
} from 'tdesign-vue-next';
import type { FormInstanceFunctions, FormRules } from 'tdesign-vue-next';
import type { ThemeProps } from '../../model/type';
import { themePropsDefaults } from '../../model/type';
import {
    type ChannelItem,
    type ChannelSettingsI18n,
    ChannelType,
    defaultChannelSettingsI18n,
    defaultChannelSettingsI18nEn,
} from '../../model/channel';
import { createChannel, modifyChannel, buildChannelUserId } from '../../service/channelApi';

// ============================================================
// Props / Emits
// ============================================================

interface Props extends ThemeProps {
    modelValue: boolean;
    /** 应用 ID */
    applicationId: string;
    /** C 端归属用户 ID */
    userId?: string;
    /** C 端 claw agent 运行态 ID */
    agentId?: string;
    /** 渠道类型：10013 钉钉 / 10016 飞书 */
    channelType: number;
    /**
     * 编辑中的渠道数据
     * - 首次配置：null（创建新渠道）
     * - 重新配置：{ channelId, spec }（修改已有渠道）
     */
    editingChannel: ChannelItem | null;
    i18n?: Partial<ChannelSettingsI18n>;
    language?: string;
}

const props = withDefaults(defineProps<Props>(), {
    ...themePropsDefaults,
    modelValue: false,
    applicationId: '',
    userId: '',
    agentId: '',
    channelType: ChannelType.DINGTALK,
    editingChannel: null,
    i18n: () => ({}),
    language: 'zh-CN',
});

const emit = defineEmits<{
    (e: 'update:modelValue', val: boolean): void;
    (e: 'submitted'): void;
    (e: 'close'): void;
}>();

// ============================================================
// I18n
// ============================================================

const mergedI18n = computed<Required<ChannelSettingsI18n>>(() => {
    const defaults = props.language?.startsWith('en')
        ? defaultChannelSettingsI18nEn
        : defaultChannelSettingsI18n;
    return { ...defaults, ...props.i18n };
});

/** 占位替换：{name} / {label} */
const fillPlaceholder = (template: string, key: string, value: string): string => {
    return template.split(`{${key}}`).join(value);
};

// ============================================================
// 渠道类型差异化配置
// ============================================================

const isDingTalk = computed(() => props.channelType === ChannelType.DINGTALK);

/** 渠道显示名 */
const channelName = computed(() => {
    return isDingTalk.value ? mergedI18n.value.channelNameDingTalk : mergedI18n.value.channelNameLark;
});

/** 主凭证字段标签：钉钉 Client ID / 飞书 App ID */
const primaryLabel = computed(() => {
    return isDingTalk.value ? mergedI18n.value.dingTalkClientIdLabel : mergedI18n.value.larkAppIdLabel;
});

/** 密钥字段标签：钉钉 Client Secret / 飞书 App Secret */
const secretLabel = computed(() => {
    return isDingTalk.value
        ? mergedI18n.value.dingTalkClientSecretLabel
        : mergedI18n.value.larkAppSecretLabel;
});

/** ModifyChannel 的 UpdateMask 字段路径（proto snake_case，对齐协议注释） */
const updateMaskPaths = computed(() => {
    return isDingTalk.value
        ? ['spec.ding_talk.app_key', 'spec.ding_talk.app_secret']
        : ['spec.lark.app_id', 'spec.lark.app_secret'];
});

// ============================================================
// v-model
// ============================================================

const visible = computed({
    get: () => props.modelValue,
    set: (v) => emit('update:modelValue', v),
});

// ============================================================
// 表单
// ============================================================

const formRef = ref<FormInstanceFunctions | null>(null);

const formData = ref({
    primary: '',
    secret: '',
});

const submitting = ref(false);

/** 是否为重新配置模式 */
const isModify = computed(() => {
    return props.editingChannel !== null && props.editingChannel.channelId > 0;
});

/** 对话框标题 */
const dialogTitle = computed(() => {
    const template = isModify.value
        ? mergedI18n.value.botCredentialDialogTitleModify
        : mergedI18n.value.botCredentialDialogTitleCreate;
    return fillPlaceholder(template, 'name', channelName.value);
});

/** 从已有渠道 spec 中读取主凭证（钉钉 AppKey / 飞书 AppId；Secret 后端一般不返回） */
const readPrimaryFromSpec = (): string => {
    const spec = props.editingChannel?.spec || {};
    if (isDingTalk.value) {
        const cfg = spec.DingTalk || {};
        return (cfg.AppKey || '') as string;
    }
    const cfg = spec.Lark || {};
    return (cfg.AppId || '') as string;
};

// 弹窗打开时初始化表单
watch(() => props.modelValue, (val) => {
    if (val) {
        formData.value = { primary: '', secret: '' };
        if (props.editingChannel) {
            formData.value.primary = readPrimaryFromSpec();
        }
    }
});

// ============================================================
// 提交
// ============================================================

/** 构造 channel_config（proto ChannelSpec oneof：DingTalk / Lark） */
const buildChannelConfig = (): Record<string, unknown> => {
    if (isDingTalk.value) {
        return {
            DingTalk: {
                AppKey: formData.value.primary,
                AppSecret: formData.value.secret,
            },
        };
    }
    return {
        Lark: {
            AppId: formData.value.primary,
            AppSecret: formData.value.secret,
        },
    };
};

const handleSubmit = async () => {
    const valid = await formRef.value?.validate();
    if (valid !== true && valid !== undefined) return;

    submitting.value = true;
    try {
        const channelConfig = buildChannelConfig();
        const userAgent = {
            userId: buildChannelUserId(props.userId || ''),
            agentId: props.agentId || '',
        };

        if (isModify.value) {
            // 重新配置：UpdateMask 精确到凭证字段，避免整体覆盖未变更字段
            await modifyChannel({
                applicationId: props.applicationId,
                channelId: props.editingChannel!.channelId,
                channelType: props.channelType,
                channelName: channelName.value,
                channelConfig,
                userAgent,
                updateMask: updateMaskPaths.value,
            });
            MessagePlugin.success(mergedI18n.value.botCredentialModifySuccess);
        } else {
            // 首次配置：UserAgent.UserId 绑派生的稳定渠道用户 id（对齐企微机器人渠道）
            await createChannel({
                applicationId: props.applicationId,
                channelType: props.channelType,
                channelName: channelName.value,
                channelConfig,
                userAgent,
            });
            MessagePlugin.success(mergedI18n.value.botCredentialCreateSuccess);
        }

        emit('submitted');
        visible.value = false;
    } catch (err: any) {
        console.error('[BotCredentialDialog] 配置失败:', err);
        MessagePlugin.error(err?.message || mergedI18n.value.botCredentialConfigFailed);
    } finally {
        submitting.value = false;
    }
};

const handleClose = () => {
    emit('close');
};

// 表单校验规则（提交时根据 i18n 动态生成，保证多语言切换后 message 也跟随变化）
const rules = computed<FormRules>(() => ({
    primary: [{
        required: true,
        whitespace: true,
        message: fillPlaceholder(mergedI18n.value.botCredentialRequired, 'label', primaryLabel.value),
        trigger: 'blur',
    }],
    secret: [{
        required: true,
        whitespace: true,
        message: fillPlaceholder(mergedI18n.value.botCredentialRequired, 'label', secretLabel.value),
        trigger: 'blur',
    }],
}));
</script>

<template>
    <Teleport to="body">
        <t-dialog
            v-model:visible="visible"
            :header="dialogTitle"
            :footer="false"
            :close-on-overlay-click="false"
            width="520px"
            class="bot-credential-dialog"
            @close="handleClose"
        >
            <div class="bcd-body">
                <t-form
                    ref="formRef"
                    :data="formData"
                    :rules="rules"
                    label-align="left"
                    :label-width="isDingTalk ? '90px' : '80px'"
                    class="bcd-form"
                >
                    <t-form-item :label="primaryLabel" name="primary" :required-mark="true">
                        <t-input
                            v-model="formData.primary"
                            :placeholder="mergedI18n.botCredentialInputPlaceholder"
                            clearable
                        />
                    </t-form-item>
                    <t-form-item :label="secretLabel" name="secret" :required-mark="true">
                        <t-input
                            v-model="formData.secret"
                            :placeholder="mergedI18n.botCredentialInputPlaceholder"
                            type="password"
                            clearable
                        />
                    </t-form-item>
                </t-form>

                <div class="bcd-footer">
                    <t-button theme="primary" size="large" :loading="submitting" @click="handleSubmit">
                        {{ mergedI18n.botCredentialConfirm }}
                    </t-button>
                    <t-button size="large" @click="visible = false">{{ mergedI18n.cancel }}</t-button>
                </div>
            </div>
        </t-dialog>
    </Teleport>
</template>

<style scoped>
/* ---- 弹窗主体对齐 WecomBotConfigDialog ---- */
.bot-credential-dialog :deep(.t-dialog__body) {
    padding: 0 var(--td-size-8) 0;
}

.bcd-body {
    width: 100%;
}

/* ---- 表单 ---- */
.bcd-form {
    margin-bottom: var(--td-size-4);
}

.bcd-form :deep(.t-form__item) {
    margin-bottom: var(--td-size-7);
}

.bcd-form :deep(.t-form__label) {
    font-size: 13px;
    color: rgba(0, 1, 10, 0.93);
}

/* ---- Footer（对齐定时任务弹窗：居中、默认尺寸按钮） ---- */
.bcd-footer {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--td-size-4);
    padding: 16px 0 0;
}
</style>
