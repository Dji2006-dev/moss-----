import { MossChatCompletionUsage, MossChatMessage, MossMonitorConfig, MossProbeResult } from '../types';
/** 流式请求使用的消息（OpenAI 规范，含 tool 角色） */
export interface MossStreamMessage {
    role: 'system' | 'user' | 'assistant' | 'tool';
    content: string;
    tool_call_id?: string;
}
/** 流式请求体：stream 必须为 true */
export interface MossStreamingChatCompletionRequest {
    model: string;
    messages: MossStreamMessage[];
    max_tokens: number;
    temperature: number;
    stream: true;
    stop?: string[];
}
/** 额度数据来源 */
export type MossQuotaSource = 'billing' | 'credit_grants' | 'probe' | 'unknown';
export interface MossBillingQuota {
    used: number;
    total: number;
    remaining: number;
    source: MossQuotaSource;
}
/** SSE 解析出的统一事件 */
export type MossStreamEvent = {
    readonly kind: 'delta';
    readonly text: string;
} | {
    readonly kind: 'usage';
    readonly usage: MossChatCompletionUsage;
} | {
    readonly kind: 'finish';
    readonly reason: string | null;
} | {
    readonly kind: 'error';
    readonly message: string;
};
export declare class MossAdapterError extends Error {
    readonly status: number;
    readonly url: string;
    constructor(message: string, status: number, url: string);
}
export declare class OpenAICompatibleAdapter {
    private readonly config;
    constructor(config: MossMonitorConfig);
    private get effectiveTimeout();
    private normalizeBase;
    /** OpenAI 规范请求头：Authorization: Bearer <API_KEY> */
    private buildHeaders;
    /** 自动拼接 /v1/chat/completions（baseURL 已含 /v1 时不重复拼接） */
    buildCompletionsURL(): string;
    buildModelsURL(): string;
    /** 用户自定义余额查询路径（自动对齐 /v1 前缀，支持绝对 URL） */
    buildBalanceURL(): string;
    private buildBillingURL;
    private request;
    buildProbeMessages(): MossChatMessage[];
    /** 探测：POST /v1/chat/completions，max_tokens 取自配置 */
    probe(signal?: AbortSignal): Promise<MossProbeResult>;
    /** 计费接口：subscription + usage 换算额度 */
    fetchBillingQuota(signal?: AbortSignal): Promise<MossBillingQuota | null>;
    /** 计费接口：credit_grants 额度 */
    fetchCreditGrants(signal?: AbortSignal): Promise<MossBillingQuota | null>;
    /** 依次尝试 billing / credit_grants */
    fetchQuota(signal?: AbortSignal): Promise<MossBillingQuota | null>;
    /** GET /v1/models 拉取模型列表 */
    fetchModels(signal?: AbortSignal): Promise<string[]>;
    /** 流式对话：POST /v1/chat/completions（stream: true），逐段解析 SSE */
    streamChatCompletion(params: {
        readonly body: MossStreamingChatCompletionRequest;
        readonly signal?: AbortSignal;
    }): AsyncGenerator<MossStreamEvent, void, undefined>;
    private formatDate;
}
