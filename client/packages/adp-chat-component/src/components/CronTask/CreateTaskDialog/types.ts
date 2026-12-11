/**
 * 新建/编辑定时任务弹窗 Props 类型定义。
 *
 * 独立成文件的原因：vite-plugin-dts 生成声明时，SFC（含顶层 await 的虚拟代码）内
 * 声明的 Props 接口即使 export 也会被当作 private name（TS4082），移到独立 .ts 文件
 * 后类型可被外部模块命名，声明生成正常。
 */
import type { CronTaskI18n, TimerTask, TimerTaskSummary } from '../../../model/cronTask';

export interface CreateTaskDialogProps {
    /** 是否可见（v-model:visible） */
    visible: boolean;
    /** 编辑中的任务（null 表示新建） */
    editingTask?: TimerTaskSummary | TimerTask | null;
    /** 应用 ID（/adp 代理必需） */
    applicationId: string;
    /** @deprecated AppTrigger 不再需要 spaceId */
    spaceId?: string;
    /**
     * 触发器作用域（proto AppTriggerScope）。
     * USER(2) = C 端访客，默认，需配合 userId；APP(1) = B 端管理员。
     */
    scope?: number;
    /** C 端访客 ID，scope=USER 时必填 */
    userId?: string;
    /** C 端 claw agent 运行态 ID（推送渠道/渠道设置按 AgentId 过滤，与远程终端渠道设置口径一致） */
    agentId?: string;
    /** 语言 */
    language?: string;
    /** i18n 覆盖 */
    i18n?: Partial<CronTaskI18n>;
}
