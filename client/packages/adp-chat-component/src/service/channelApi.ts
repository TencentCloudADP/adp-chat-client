/**
 * 渠道 API 服务
 * 通过 /adp/<Action> 通用转发端点调用 app_channel/v2 接口
 * 对应 proto：app/app_channel/v2/external.proto
 *   - CreateChannel / DescribeChannel / DescribeChannelList / ModifyChannel / DeleteChannel
 * 所有调用 scene 固定为 1（C_END / claw 模式）
 */
import { httpService } from './httpService';

// ============================================================
// 配置
// ============================================================

/** 渠道 API 路径配置 */
export interface ChannelApiConfig {
    /** 创建渠道 */
    createChannelApi?: string;
    /** 获取渠道详情 */
    describeChannelApi?: string;
    /** 获取渠道列表 */
    describeChannelListApi?: string;
    /** 修改渠道 */
    modifyChannelApi?: string;
    /** 删除渠道 */
    deleteChannelApi?: string;
}

export const defaultChannelApiConfig: ChannelApiConfig = {
    createChannelApi: '/adp/CreateChannel',
    describeChannelApi: '/adp/DescribeChannel',
    describeChannelListApi: '/adp/DescribeChannelList',
    modifyChannelApi: '/adp/ModifyChannel',
    deleteChannelApi: '/adp/DeleteChannel',
};

// ============================================================
// 类型定义
// ============================================================

/** 渠道场景（proto ChannelScene） */
export const ChannelScene = {
    B_END: 0,  // B 端场景（应用发布渠道）
    C_END: 1,  // C 端场景（claw 模式 IM 渠道）
} as const;
export type ChannelScene = typeof ChannelScene[keyof typeof ChannelScene];

/** C 端渠道连接状态（proto ClawChannelStatus） */
export const ClawChannelStatus = {
    UNSPECIFIED: 0,
    INIT: 1,    // 初始
    SUCCESS: 2, // 连接成功
    FAIL: 3,    // 连接失败
} as const;
export type ClawChannelStatus = typeof ClawChannelStatus[keyof typeof ClawChannelStatus];

/** 渠道类型枚举（proto common/v2 ChannelType） */
export const ChannelType = {
    UNSPECIFIED: 0,
    WECOM: 10002,               // 企微应用
    WXKF: 10004,                // 微信客服
    YUANBAO_WECOM_ROBOT: 10009, // 企微智能机器人
    LINE: 10011,                // LINE
    TELEGRAM: 10012,            // Telegram
    DINGTALK: 10013,            // 钉钉机器人
    WECOM_ROBOT_WS: 10014,      // 企微智能机器人（WebSocket 长连接）
    WECHAT_CLAWBOT: 10015,      // 微信 iLink ClawBot
    LARK: 10016,                // 飞书机器人（WebSocket 长连接）
} as const;
export type ChannelType = typeof ChannelType[keyof typeof ChannelType];

/** 接口返回的原始渠道项 */
export interface ChannelRawItem {
    ChannelId?: number;
    ChannelStatus?: number;
    ConnectStatus?: number;
    CreateTime?: number;
    UpdateTime?: number;
    Updater?: string;
    Spec?: ChannelSpecRaw;
    [key: string]: unknown;
}

/** 接口返回的原始 ChannelSpec */
export interface ChannelSpecRaw {
    Scene?: number;
    ChannelType?: number;
    ChannelName?: string;
    Description?: string;
    UserAgent?: {
        UserId?: string;
        AgentId?: string;
    };
    /** 微信 ClawBot 配置（QrcodeStatus 为扫码状态：wait / scan / confirmed / expired） */
    WechatClawBot?: {
        QrcodeStatus?: string;
        [key: string]: unknown;
    };
    /** 企微智能机器人配置（存在即表示已提交凭证） */
    WecomRobot?: {
        Websocket?: {
            BotId?: string;
            BotSecret?: string;
            BindType?: number;
        };
        [key: string]: unknown;
    };
    /** 钉钉机器人配置（存在即表示已提交凭证；AppSecret 后端一般不返回） */
    DingTalk?: {
        AppKey?: string;
        AppSecret?: string;
        [key: string]: unknown;
    };
    /** 飞书机器人配置（存在即表示已提交凭证；AppSecret 后端一般不返回） */
    Lark?: {
        AppId?: string;
        AppSecret?: string;
        [key: string]: unknown;
    };
    [key: string]: unknown;
}

/** 规范化后的渠道项（组件内使用） */
export interface ChannelItem {
    channelId: number;
    channelType: number;
    channelName: string;
    description: string;
    connectStatus: ClawChannelStatus;
    /** 微信 ClawBot 二维码扫码状态（wait / scan / confirmed / expired） */
    qrcodeStatus?: string;
    /** 企微智能机器人配置是否存在（存在即已提交凭证） */
    wecomRobot?: boolean;
    /** 钉钉机器人配置是否存在（存在即已提交凭证） */
    dingTalk?: boolean;
    /** 飞书机器人配置是否存在（存在即已提交凭证） */
    lark?: boolean;
    createTime: number;
    updateTime: number;
    spec: ChannelSpecRaw;
}

/** DescribeChannelList 请求参数 */
export interface DescribeChannelListParams {
    applicationId: string;
    pageNumber?: number;
    pageSize?: number;
    /** 过滤条件（支持 ChannelType / ChannelStatus / AgentId / UserId 等维度） */
    filterList?: Array<{ Name: string; ValueList: string[]; Operator: number }>;
    /** 按 AgentId 过滤（快捷方式，自动转换为 FilterList[{ Name: 'AgentId', ... }]） */
    agentId?: string;
}

/** DescribeChannelList 响应 */
export interface DescribeChannelListResponse {
    totalCount: number;
    channelList: ChannelItem[];
}

/** CreateChannel 请求参数 */
export interface CreateChannelParams {
    applicationId: string;
    channelType: number;
    channelName?: string;
    description?: string;
    /**
     * C 端 claw 模式专用：归属用户 + agent 运行态标识
     * 对应 proto UserAgentReference { UserId, AgentId }
     */
    userAgent?: {
        userId: string;
        agentId: string;
    };
    /** 渠道类型对应的配置（proto ChannelSpec oneof channel_config） */
    channelConfig?: Record<string, unknown>;
}

/** DescribeChannel 请求参数 */
export interface DescribeChannelParams {
    applicationId: string;
    channelId: number;
}

/** DeleteChannel 请求参数 */
export interface DeleteChannelParams {
    applicationId: string;
    channelId: number;
}

/** ModifyChannel 请求参数 */
export interface ModifyChannelParams {
    applicationId: string;
    channelId: number;
    channelType?: number;
    channelName?: string;
    description?: string;
    channelConfig?: Record<string, unknown>;
    userAgent?: {
        userId: string;
        agentId: string;
    };
    /** 更新字段掩码 */
    updateMask?: string[];
}

// ============================================================
// 通用请求封装
// ============================================================

async function forwardRequest(
    url: string,
    applicationId: string,
    payload: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
    const response = await httpService.post(url, { ApplicationId: applicationId, Payload: payload });
    const data = (response?.Response || response || {}) as Record<string, unknown>;
    if (data.Error && typeof data.Error === 'object') {
        const err = data.Error as Record<string, unknown>;
        const code = (err.Code || '') as string;
        const message = (err.Message || '请求失败') as string;
        throw new Error(`[${code}] ${message}`);
    }
    return data;
}

// ============================================================
// 数据转换
// ============================================================

/**
 * 生成渠道归属用户 ID（写入 spec.UserAgent.UserId）。
 *
 * 需求（对齐 adp-b2c C 端用户模型）：
 *   - 每个登录用户「稳定唯一」：同一账号任何时候派生结果都一致；
 *   - 该用户「所有渠道共用同一个」：便于按此 UserId 聚合该用户名下的渠道会话；
 *   - 不用 bot_id（bot_id 是机器人标识，且实测渠道会话未归到 bot_id 下）；
 *   - 与账号自身应用会话隔离：加 `chatclient_` 前缀，使其区别于账号 chat 用的原始 id。
 *
 * 实现：从登录账号 id 派生 `chatclient_<accountId>`。
 *   - 唯一性：账号 id 全局唯一 → 派生值必然唯一（比自增 count 更可靠，count 需中心协调防重）；
 *   - 存储：无需像 AgentId 那样单独持久化——账号 id 已存在后端 /account/info，
 *     随时可复现同一个 UserId，天然稳定。
 *   - 幂等：入参已带 `chatclient_` 前缀时原样返回。上游（Index 的 cronTaskUserId /
 *     channelSettingUserId）已派生过一次，这里再调曾产生 `chatclient_chatclient_xxx`
 *     双前缀脏数据写入 spec.UserAgent.UserId，导致渠道归属匹配失败。
 */
/** 渠道归属用户 ID 前缀（与账号自身会话隔离，对齐 webim 语义） */
const CHANNEL_USER_ID_PREFIX = 'chatclient_';

export function buildChannelUserId(accountId: string): string {
    const id = (accountId || '').trim();
    if (!id) return '';
    return id.startsWith(CHANNEL_USER_ID_PREFIX) ? id : `${CHANNEL_USER_ID_PREFIX}${id}`;
}

/**
 * 归一化渠道归属用户 ID：折叠历史重复前缀（如 `chatclient_chatclient_x` → `chatclient_x`）。
 * 仅用于匹配比较（兼容存量双前缀脏数据），不要用归一化值创建/更新渠道——
 * 新渠道会话按 spec.UserAgent.UserId 原值归属。
 */
export function normalizeChannelUserId(userId: string): string {
    let id = (userId || '').trim();
    while (id.startsWith(CHANNEL_USER_ID_PREFIX + CHANNEL_USER_ID_PREFIX)) {
        id = id.slice(CHANNEL_USER_ID_PREFIX.length);
    }
    return id;
}

/**
 * 递归去除对象/数组中所有字符串值的前后空白符（渠道凭证等参数防御性处理）。
 * 仅处理字符串值，键名与非字符串类型保持不变。
 */
function trimSpecStrings<T>(value: T): T {
    if (typeof value === 'string') return value.trim() as T;
    if (Array.isArray(value)) return value.map((item) => trimSpecStrings(item)) as T;
    if (value && typeof value === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
            out[k] = trimSpecStrings(v);
        }
        return out as T;
    }
    return value;
}

/** 将原始渠道数据标准化为 ChannelItem */
function normalizeChannelItem(raw: ChannelRawItem): ChannelItem {
    const spec = raw.Spec || {};
    return {
        channelId: (raw.ChannelId || 0) as number,
        channelType: (spec.ChannelType || raw.ChannelType || 0) as number,
        channelName: (spec.ChannelName || raw.ChannelName || '') as string,
        description: (spec.Description || raw.Description || '') as string,
        connectStatus: ((raw.ConnectStatus ?? raw.ChannelStatus ?? ClawChannelStatus.UNSPECIFIED) as ClawChannelStatus),
        // WecomRobot / QrcodeStatus 均位于 Spec 内：企微 Spec.WecomRobot（存在即已提交凭证）；
        // 微信 Spec.WechatClawBot.QrcodeStatus（扫码状态）
        qrcodeStatus: (spec.WechatClawBot?.QrcodeStatus || '') as string,
        wecomRobot: !!spec.WecomRobot,
        dingTalk: !!spec.DingTalk,
        lark: !!spec.Lark,
        createTime: (raw.CreateTime || 0) as number,
        updateTime: (raw.UpdateTime || 0) as number,
        spec: spec as ChannelSpecRaw,
    };
}

// ============================================================
// API 方法
// ============================================================

/**
 * 获取渠道列表（scene=1，C 端 claw 模式）
 * 传参对齐 adp-frontend gpt-demo 渠道管理页（DescribeChannelList 生产实测）：
 * PageNumber 1-based 直传（pagination.index 从 1 开始）；FilterList 空时不携带。
 */
export async function describeChannelList(
    params: DescribeChannelListParams,
    apiPath?: string,
): Promise<DescribeChannelListResponse> {
    // 合并 filterList：显式传入的 filterList + agentId 快捷参数
    const filterList = [...(params.filterList || [])];
    if (params.agentId) {
        filterList.push({ Name: 'AgentId', ValueList: [params.agentId], Operator: 0 });
    }
    const data = await forwardRequest(
        apiPath || defaultChannelApiConfig.describeChannelListApi!,
        params.applicationId,
        {
            AppId: params.applicationId,
            Scene: ChannelScene.C_END,
            // proto 约定页码从 1 开始（必须 >0），1-based 直传不做 -1 转换
            PageNumber: params.pageNumber ?? 1,
            PageSize: params.pageSize ?? 100,
            // FilterList 为空时不携带（对齐 gpt-demo release/channel/index.vue）
            ...(filterList.length > 0 ? { FilterList: filterList } : {}),
        },
    );
    const rawList = (data.ChannelList || data.channel_list || []) as ChannelRawItem[];
    return {
        totalCount: (data.TotalCount || data.total_count || 0) as number,
        channelList: rawList.map(normalizeChannelItem),
    };
}

/**
 * 获取渠道详情
 */
export async function describeChannel(
    params: DescribeChannelParams,
    apiPath?: string,
): Promise<ChannelItem> {
    const data = await forwardRequest(
        apiPath || defaultChannelApiConfig.describeChannelApi!,
        params.applicationId,
        {
            AppId: params.applicationId,
            ChannelId: params.channelId,
            Scene: ChannelScene.C_END,
        },
    );
    const raw = (data.Channel || data.channel || data) as ChannelRawItem;
    return normalizeChannelItem(raw);
}

/**
 * 创建渠道
 */
export async function createChannel(
    params: CreateChannelParams,
    apiPath?: string,
): Promise<{ channelId: number; qrcodeUrl?: string }> {
    const spec: Record<string, unknown> = {
        Scene: ChannelScene.C_END,
        ChannelType: params.channelType,
        ChannelName: params.channelName || '',
        Description: params.description || '',
    };
    // C 端归属信息（scene=C_END 时必传，值从调用方获取或留空）
    spec.UserAgent = {
        UserId: params.userAgent?.userId || '',
        AgentId: params.userAgent?.agentId || '',
    };
    // 合并渠道配置（如 WecomRobot, WechatClawBot 等）
    if (params.channelConfig) {
        Object.assign(spec, params.channelConfig);
    }
    const data = await forwardRequest(
        apiPath || defaultChannelApiConfig.createChannelApi!,
        params.applicationId,
        {
            AppId: params.applicationId,
            // 统一去除字符串参数前后空白符（如手动粘贴的凭证带空格）
            Spec: trimSpecStrings(spec),
        },
    );
    return {
        channelId: (data.ChannelId || data.channel_id || 0) as number,
        qrcodeUrl: (data.QrcodeUrl || data.qrcode_url || '') as string,
    };
}

/**
 * 修改渠道
 */
export async function modifyChannel(
    params: ModifyChannelParams,
    apiPath?: string,
): Promise<void> {
    const spec: Record<string, unknown> = {};
    /** Spec JSON name → UpdateMask Path（proto snake_case，对齐协议注释） */
    const SPEC_FIELD_MASK_PATHS: Record<string, string> = {
        ChannelType: 'spec.channel_type',
        ChannelName: 'spec.channel_name',
        Description: 'spec.description',
        UserAgent: 'spec.user_agent',
        WecomRobot: 'spec.wecom_robot',
        WechatClawBot: 'spec.wechat_clawbot',
        Wechatapp: 'spec.wechat',
        WecomApp: 'spec.wecom_app',
        Lark: 'spec.lark',
        Line: 'spec.line',
        Telegram: 'spec.telegram',
        DingTalk: 'spec.ding_talk',
        WechatCustomerService: 'spec.wechat_customer_service',
    };

    if (params.channelType !== undefined) spec.ChannelType = params.channelType;
    if (params.channelName !== undefined) spec.ChannelName = params.channelName;
    if (params.description !== undefined) spec.Description = params.description;
    if (params.userAgent && (params.userAgent.userId || params.userAgent.agentId)) {
        spec.UserAgent = {
            UserId: params.userAgent.userId || '',
            AgentId: params.userAgent.agentId || '',
        };
    }
    if (params.channelConfig) Object.assign(spec, params.channelConfig);

    // 自动生成 UpdateMask：遍历 spec 中的 key，映射为 PascalCase 字段路径
    const maskPaths: string[] = params.updateMask || [];
    if (maskPaths.length === 0) {
        for (const key of Object.keys(spec)) {
            const maskPath = SPEC_FIELD_MASK_PATHS[key];
            if (maskPath) {
                maskPaths.push(maskPath);
            }
        }
    }

    await forwardRequest(
        apiPath || defaultChannelApiConfig.modifyChannelApi!,
        params.applicationId,
        {
            AppId: params.applicationId,
            ChannelId: params.channelId,
            Scene: ChannelScene.C_END,
            // 统一去除字符串参数前后空白符（与 createChannel 一致）
            Spec: trimSpecStrings(spec),
            UpdateMask: maskPaths.length > 0 ? { Paths: maskPaths } : undefined,
        },
    );
}

/**
 * 删除渠道
 */
export async function deleteChannel(
    params: DeleteChannelParams,
    apiPath?: string,
): Promise<void> {
    await forwardRequest(
        apiPath || defaultChannelApiConfig.deleteChannelApi!,
        params.applicationId,
        {
            AppId: params.applicationId,
            ChannelId: params.channelId,
            Scene: ChannelScene.C_END,
        },
    );
}
