/**
 * 渠道列表全局变更事件（模块级 pub/sub）。
 *
 * 背景：ChannelSettingsDialog 可能从多处打开（远程终端列表入口、定时任务推送渠道的
 * 设置图标等），任一处配置/清除渠道后，所有展示渠道数据的组件（如左侧远程终端列表）
 * 都需要同步刷新。此前仅父组件通过 @refreshed 接收，跨入口无法通知。
 *
 * 约定：ChannelSettingsDialog 每次成功拉取渠道列表后广播（携带本次请求结果），
 * 监听方按 applicationId 匹配后直接消费数据，避免重复请求。
 */
import type { ChannelItem } from './channelApi';

/** 事件载荷 */
export interface ChannelListRefreshedPayload {
    /** 触发刷新的应用 ID，监听方据此过滤 */
    applicationId: string;
    /** 本次 DescribeChannelList 拉到的渠道列表（共享同一次请求结果） */
    channelList: ChannelItem[];
}

type Handler = (payload: ChannelListRefreshedPayload) => void;

const handlers = new Set<Handler>();

/** 订阅渠道列表刷新事件，返回取消订阅函数 */
export function onChannelListRefreshed(handler: Handler): () => void {
    handlers.add(handler);
    return () => {
        handlers.delete(handler);
    };
}

/** 广播渠道列表刷新事件（带数据，监听方无需重复请求） */
export function emitChannelListRefreshed(payload: ChannelListRefreshedPayload): void {
    handlers.forEach((handler) => {
        try {
            handler(payload);
        } catch (err) {
            console.error('[channelEvent] handler error:', err);
        }
    });
}
