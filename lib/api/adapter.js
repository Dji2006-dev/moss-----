"use strict";
/* ============ MOSS Monitor :: OpenAI Compatible Adapter（严格 OpenAI 协议） ============ */
Object.defineProperty(exports, "__esModule", { value: true });
exports.OpenAICompatibleAdapter = exports.MossAdapterError = void 0;
const types_1 = require("../types");
/* ------------------------------ 错误类型 ------------------------------ */
class MossAdapterError extends Error {
    constructor(message, status, url) {
        super(message);
        this.name = 'MossAdapterError';
        this.status = status;
        this.url = url;
    }
}
exports.MossAdapterError = MossAdapterError;
/* ------------------------------ 适配器 ------------------------------ */
class OpenAICompatibleAdapter {
    constructor(config) {
        this.config = config;
    }
    get effectiveTimeout() {
        return this.config.requestTimeout > 0 ? this.config.requestTimeout : types_1.MOSS_DEFAULT_REQUEST_TIMEOUT;
    }
    normalizeBase() {
        return this.config.baseURL.trim().replace(/\/+$/, '');
    }
    /** OpenAI 规范请求头：Authorization: Bearer <API_KEY> */
    buildHeaders() {
        const headers = {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.config.apiKey}`,
        };
        return headers;
    }
    /** 自动拼接 /v1/chat/completions（baseURL 已含 /v1 时不重复拼接） */
    buildCompletionsURL() {
        const base = this.normalizeBase();
        if (/\/v1$/i.test(base))
            return `${base}/chat/completions`;
        return `${base}/v1/chat/completions`;
    }
    buildModelsURL() {
        const base = this.normalizeBase();
        if (/\/v1$/i.test(base))
            return `${base}/models`;
        return `${base}/v1/models`;
    }
    /** 用户自定义余额查询路径（自动对齐 /v1 前缀，支持绝对 URL） */
    buildBalanceURL() {
        const base = this.normalizeBase();
        const raw = this.config.balancePath.trim().length > 0 ? this.config.balancePath.trim() : types_1.MOSS_DEFAULT_BALANCE_PATH;
        if (/^https?:\/\//i.test(raw))
            return raw;
        const path = raw.startsWith('/') ? raw : `/${raw}`;
        const baseEndsWithV1 = /\/v1$/i.test(base);
        const pathStartsWithV1 = /^\/v1(\/|$)/i.test(path);
        if (baseEndsWithV1 && pathStartsWithV1)
            return `${base}${path.slice(3)}`;
        return `${base}${path}`;
    }
    buildBillingURL(subPath, query) {
        const base = this.normalizeBase();
        const suffix = query.length > 0 ? `${subPath}?${query}` : subPath;
        if (/\/v1$/i.test(base))
            return `${base}${suffix.slice(3)}`;
        return `${base}${suffix}`;
    }
    async request(options) {
        const controller = new AbortController();
        const forwardAbort = () => {
            controller.abort();
        };
        if (options.signal) {
            if (options.signal.aborted)
                controller.abort();
            else
                options.signal.addEventListener('abort', forwardAbort, { once: true });
        }
        const timer = setTimeout(() => {
            controller.abort();
        }, options.timeoutMs);
        try {
            const response = await fetch(options.path, {
                method: options.method,
                headers: this.buildHeaders(),
                body: options.body === null ? undefined : JSON.stringify(options.body),
                signal: controller.signal,
            });
            const status = response.status;
            const text = await response.text();
            if (!response.ok) {
                throw new MossAdapterError(`HTTP ${status} ${text.slice(0, 200)}`, status, options.path);
            }
            if (text.length === 0) {
                throw new MossAdapterError('空响应体', status, options.path);
            }
            const data = JSON.parse(text);
            return { status, data };
        }
        catch (error) {
            if (error instanceof MossAdapterError)
                throw error;
            if (error instanceof Error && error.name === 'AbortError') {
                throw new MossAdapterError(`请求超时或被中止（${options.timeoutMs}ms）`, 0, options.path);
            }
            const message = error instanceof Error ? error.message : String(error);
            throw new MossAdapterError(message, 0, options.path);
        }
        finally {
            clearTimeout(timer);
            if (options.signal)
                options.signal.removeEventListener('abort', forwardAbort);
        }
    }
    buildProbeMessages() {
        return [
            { role: 'system', content: 'You are MOSS, a quota probe. Reply with exactly: OK' },
            { role: 'user', content: 'ping' },
        ];
    }
    /** 探测：POST /v1/chat/completions，max_tokens 取自配置 */
    async probe(signal) {
        const startedAt = Date.now();
        const body = {
            model: this.config.model,
            messages: this.buildProbeMessages(),
            max_tokens: this.config.probeMaxTokens > 0 ? this.config.probeMaxTokens : types_1.MOSS_DEFAULT_PROBE_MAX_TOKENS,
            temperature: 0,
            stream: false,
        };
        try {
            const { status, data } = await this.request({
                path: this.buildCompletionsURL(),
                method: 'POST',
                body,
                timeoutMs: this.effectiveTimeout,
                signal,
            });
            const usage = data.usage ?? null;
            return { ok: true, httpStatus: status, latencyMs: Date.now() - startedAt, usage, error: null };
        }
        catch (error) {
            const status = error instanceof MossAdapterError ? error.status : 0;
            const message = error instanceof Error ? error.message : String(error);
            return { ok: false, httpStatus: status, latencyMs: Date.now() - startedAt, usage: null, error: message };
        }
    }
    /** 计费接口：subscription + usage 换算额度 */
    async fetchBillingQuota(signal) {
        try {
            const subscription = await this.request({
                path: this.buildBillingURL('/v1/dashboard/billing/subscription', ''),
                method: 'GET',
                body: null,
                timeoutMs: this.effectiveTimeout,
                signal,
            });
            const total = subscription.data.hard_limit_usd > 0 ? subscription.data.hard_limit_usd : subscription.data.system_hard_limit_usd;
            if (total <= 0)
                return null;
            const end = new Date();
            const start = new Date(end.getTime() - 90 * 24 * 60 * 60 * 1000);
            const query = `start_date=${this.formatDate(start)}&end_date=${this.formatDate(end)}`;
            const usage = await this.request({
                path: this.buildBillingURL('/v1/dashboard/billing/usage', query),
                method: 'GET',
                body: null,
                timeoutMs: this.effectiveTimeout,
                signal,
            });
            const used = usage.data.total_usage / 100;
            return { used, total, remaining: total - used, source: 'billing' };
        }
        catch {
            return null;
        }
    }
    /** 计费接口：credit_grants 额度 */
    async fetchCreditGrants(signal) {
        try {
            const { data } = await this.request({
                path: this.buildBillingURL('/v1/dashboard/billing/credit_grants', ''),
                method: 'GET',
                body: null,
                timeoutMs: this.effectiveTimeout,
                signal,
            });
            if (data.total_granted <= 0)
                return null;
            return {
                used: data.total_used,
                total: data.total_granted,
                remaining: data.total_available,
                source: 'credit_grants',
            };
        }
        catch {
            return null;
        }
    }
    /** 依次尝试 billing / credit_grants */
    async fetchQuota(signal) {
        const billing = await this.fetchBillingQuota(signal);
        if (billing !== null)
            return billing;
        return this.fetchCreditGrants(signal);
    }
    /** GET /v1/models 拉取模型列表 */
    async fetchModels(signal) {
        const { data } = await this.request({
            path: this.buildModelsURL(),
            method: 'GET',
            body: null,
            timeoutMs: this.effectiveTimeout,
            signal,
        });
        const models = data.data ?? [];
        const ids = [];
        for (const item of models) {
            if (typeof item.id === 'string' && item.id.length > 0)
                ids.push(item.id);
        }
        return ids;
    }
    /** 流式对话：POST /v1/chat/completions（stream: true），逐段解析 SSE */
    async *streamChatCompletion(params) {
        const controller = new AbortController();
        const forwardAbort = () => {
            controller.abort();
        };
        if (params.signal) {
            if (params.signal.aborted)
                controller.abort();
            else
                params.signal.addEventListener('abort', forwardAbort, { once: true });
        }
        const timer = setTimeout(() => {
            controller.abort();
        }, this.effectiveTimeout);
        let response;
        try {
            response = await fetch(this.buildCompletionsURL(), {
                method: 'POST',
                headers: this.buildHeaders(),
                body: JSON.stringify(params.body),
                signal: controller.signal,
            });
        }
        catch (error) {
            clearTimeout(timer);
            if (params.signal)
                params.signal.removeEventListener('abort', forwardAbort);
            const message = error instanceof Error ? error.message : String(error);
            yield { kind: 'error', message: `连接失败：${message}` };
            return;
        }
        if (!response.ok || response.body === null) {
            const text = await response.text().catch(() => '');
            clearTimeout(timer);
            if (params.signal)
                params.signal.removeEventListener('abort', forwardAbort);
            yield { kind: 'error', message: `HTTP ${response.status} ${text.slice(0, 200)}` };
            return;
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finished = false;
        try {
            while (!finished) {
                const chunk = await reader.read();
                if (chunk.done)
                    break;
                buffer += decoder.decode(chunk.value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop() ?? '';
                for (const line of lines) {
                    const trimmed = line.trim();
                    if (!trimmed.startsWith('data:'))
                        continue;
                    const payload = trimmed.slice(5).trim();
                    if (payload === '[DONE]') {
                        finished = true;
                        break;
                    }
                    let parsed;
                    try {
                        parsed = JSON.parse(payload);
                    }
                    catch {
                        continue;
                    }
                    const usage = parsed.usage;
                    if (usage != null) {
                        yield { kind: 'usage', usage };
                    }
                    for (const choice of parsed.choices) {
                        const deltaContent = choice.delta.content;
                        if (typeof deltaContent === 'string' && deltaContent.length > 0) {
                            yield { kind: 'delta', text: deltaContent };
                        }
                        if (choice.finish_reason !== null) {
                            yield { kind: 'finish', reason: choice.finish_reason };
                            finished = true;
                        }
                    }
                }
            }
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            yield { kind: 'error', message };
        }
        finally {
            clearTimeout(timer);
            if (params.signal)
                params.signal.removeEventListener('abort', forwardAbort);
        }
    }
    formatDate(date) {
        const year = date.getUTCFullYear();
        const month = String(date.getUTCMonth() + 1).padStart(2, '0');
        const day = String(date.getUTCDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }
}
exports.OpenAICompatibleAdapter = OpenAICompatibleAdapter;
