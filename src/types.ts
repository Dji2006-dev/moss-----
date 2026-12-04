
/* ================================ MOSS Monitor :: Shared Types ================================ */

/** OpenAI 兼容协议类型（Provider 注册时必须显式声明） */
export type MossProtocol = 'openai-completions' | 'openai' | 'openai-responses' | 'openai';

/* ------------------------------ 默认常量 ------------------------------ */

export const MOSS_DEFAULT_PROTOCOL: MossProtocol = 'openai-completions';
export const MOSS_DEFAULT_BALANCE_PATH = '/v1/chat/completions';
export const MOSS_DEFAULT_POLLING_INTERVAL = 10 * 60 * 1000; // 10 分钟
export const MOSS_DEFAULT_ALERT_THRESHOLD = 20; // 低于 20% 触发红色闪烁
export const MOSS_DEFAULT_REQUEST_TIMEOUT = 15 * 1000;
export const MOSS_DEFAULT_PROBE_MAX_TOKENS = 1;

/* ------------------------------ 配置 ------------------------------ */

/** 单个监控目标配置 */
export interface MossMonitorConfig {
  /** 协议类型：强制声明为 OpenAI 兼容协议 */
  protocol: MossProtocol;
  /** 服务 BaseURL，例如 https://api.openai.com */
  baseURL: string;
  /** API Key：将以 Authorization: Bearer <API_KEY> 形式携带 */
  apiKey: string;
  /** 模型名，例如 gpt-4o-mini */
  model: string;
  /** 卡片标题 */
  label: string;
  /** 余额查询路径，默认 /v1/chat/completions */
  balancePath: string;
  /** 是否启用后台轮询 */
  enablePolling: boolean;
  /** 轮询间隔（毫秒），默认 600000 */
  pollingInterval: number;
  /** 低额告警阈值（百分比），默认 20 */
  alertThreshold: number;
  /** 探测请求的 max_tokens，默认 1 */
  probeMaxTokens: number;
  /** 请求超时（毫秒），默认 15000 */
  requestTimeout: number;
}

/** 插件根配置：支持多开 */
export interface MossMonitorPluginConfig {
  monitors: MossMonitorConfig[];
}

/* ------------------------------ OpenAI Wire Types ------------------------------ */

export type MossChatRole = 'system' | 'user' | 'assistant';

export interface MossChatMessage {
  role: MossChatRole;
  content: string;
}

export interface MossChatCompletionRequest {
  model: string;
  messages: MossChatMessage[];
  max_tokens: number;
  temperature: number;
  stream: false;
}

export interface MossChatCompletionChoice {
  index: number;
  message: MossChatMessage;
  finish_reason: string | null;
}

export interface MossChatCompletionUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

export interface MossChatCompletionResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: MossChatCompletionChoice[];
  usage: MossChatCompletionUsage;
}

/** OpenAI /v1/dashboard/billing/subscription 形状 */
export interface MossSubscriptionResponse {
  object: string;
  has_payment_method: boolean;
  soft_limit_usd: number;
  hard_limit_usd: number;
  system_hard_limit_usd: number;
  access_until: number | null;
}

/** OpenAI /v1/dashboard/billing/usage 形状 */
export interface MossUsageResponse {
  object: string;
  total_usage: number;
}

/** OpenAI /v1/dashboard/billing/credit_grants 形状 */
export interface MossCreditGrantsResponse {
  object: string;
  total_granted: number;
  total_used: number;
  total_available: number;
  grants: MossCreditGrant[];
}

export interface MossCreditGrant {
  object: string;
  id: string;
  grant_amount: number;
  used_amount: number;
  effective_at: number | null;
  expires_at: number | null;
}

/* ------------------------------ 快照与布局 ------------------------------ */

export type MossCardStatus = 'ok' | 'warning' | 'error' | 'pending';

export interface MossQuotaSnapshot {
  /** 稳定 id：baseURL + model 派生 */
  id: string;
  label: string;
  protocol: MossProtocol;
  baseURL: string;
  model: string;
  /** 已用额度 */
  used: number;
  /** 总额度 */
  total: number;
  /** 剩余额度 */
  remaining: number;
  /** 已用百分比 0-100 */
  usedPercent: number;
  status: MossCardStatus;
  message: string;
  /** 数据更新时间戳（毫秒） */
  updatedAt: number;
}

export interface MossCardLayout {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MossMonitorState {
  cards: Record<string, MossQuotaSnapshot>;
  layouts: Record<string, MossCardLayout>;
}

/* ------------------------------ 客户端 <-> 服务端 消息 ------------------------------ */

export interface MossSnapshotQuery {
  force: boolean;
}

export interface MossSnapshotResult {
  cards: MossQuotaSnapshot[];
  pollingInterval: number;
  serverTime: number;
}

export interface MossRefreshQuery {
  id: string;
}

export interface MossRefreshResult {
  snapshot: MossQuotaSnapshot | null;
}

export interface MossProbeResult {
  ok: boolean;
  httpStatus: number;
  latencyMs: number;
  usage: MossChatCompletionUsage | null;
  error: string | null;
}
