/* ==================== MOSS Monitor :: 后端主入口（DSH / Cordis 插件） ==================== */

import { Context, Logger, Schema, Service } from 'cordis'
// @ts-ignore dsh does not currently ship type declarations.
import { LlmAdapter } from 'dsh'
// @ts-ignore dsh does not currently ship type declarations.
import type { ContentBlock, GenerateOptions, LlmConfigurableProvider, LlmDiscoveredModel, LlmModelDiscoveryRequest, LlmModelInfo, LlmProviderInfo, LlmResolvedModelInfo, RequestMessage, StreamChunk } from 'dsh'
import {
  MossBillingQuota,
  MossStreamMessage,
  MossStreamingChatCompletionRequest,
  OpenAICompatibleAdapter,
} from './api/adapter'
import {
  MOSS_DEFAULT_ALERT_THRESHOLD,
  MOSS_DEFAULT_BALANCE_PATH,
  MOSS_DEFAULT_POLLING_INTERVAL,
  MOSS_DEFAULT_PROBE_MAX_TOKENS,
  MOSS_DEFAULT_REQUEST_TIMEOUT,
  MossCardStatus,
  MossMonitorConfig,
  MossMonitorPluginConfig,
  MossQuotaSnapshot,
} from './types'

/* ------------------------------ 协议与路由常量 ------------------------------ */

export const MOSS_PROVIDER_ID = 'moss-openai'
export const MOSS_PROVIDER_API = 'openai-completions' as const

/* ------------------------------ 消息转换 ------------------------------ */

function contentBlockToText(block: ContentBlock): string | null {
  if (block.type === 'text') return block.text
  if (block.type === 'file') return `[file: ${block.attachment.name}]`
  if (block.type === 'image') return '[image]'
  if (block.type === 'tool-call') return `[tool call ${block.name}: ${block.arguments}]`
  return null
}

function messageContentToText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    const parts: string[] = []
    for (const item of content as readonly unknown[]) {
      const text = contentBlockToText(item as ContentBlock)
      if (text !== null) parts.push(text)
    }
    return parts.join('\n')
  }
  return ''
}

function requestMessageToOpenAI(message: RequestMessage): MossStreamMessage {
  const content = messageContentToText(message.content)
  if (message.role === 'tool') {
    const toolCallId = (message as { readonly toolCallId?: string }).toolCallId ?? ''
    return { role: 'tool', content, tool_call_id: toolCallId }
  }
  if (message.role === 'assistant') return { role: 'assistant', content }
  if (message.role === 'system' || message.role === 'developer') return { role: 'system', content }
  return { role: 'user', content }
}

/* ------------------------------ LLM Adapter ------------------------------ */

class MossOpenAiAdapter extends LlmAdapter {
  private readonly resolveMonitor: () => MossMonitorConfig | null
  private readonly customLogger: Logger

  constructor(resolveMonitor: () => MossMonitorConfig | null, logger: Logger) {
    super()
    this.resolveMonitor = resolveMonitor
    this.customLogger = logger
  }

  providerInfo(_provider: string): LlmProviderInfo {
    return { id: MOSS_PROVIDER_ID, name: 'MOSS OpenAI Compatible' }
  }

  async listModels(_provider: string): Promise<readonly LlmModelInfo[]> {
    const monitor = this.resolveMonitor()
    if (monitor === null) return []
    const upstream = new OpenAICompatibleAdapter(monitor)
    try {
      const ids = await upstream.fetchModels()
      return ids.map((id) => {
        const info: LlmModelInfo = { provider: MOSS_PROVIDER_ID, id, name: id }
        return info
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.customLogger.warn(`拉取模型列表失败：${message}`)
      const fallback: LlmModelInfo = { provider: MOSS_PROVIDER_ID, id: monitor.model, name: monitor.model }
      return [fallback]
    }
  }

  async resolveModel(provider: string, model: string, _signal?: AbortSignal): Promise<LlmResolvedModelInfo> {
    const info = this.providerInfo(provider)
    const resolved: LlmResolvedModelInfo = { provider: info.id, id: model, name: model }
    return resolved
  }

  async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const monitor = this.resolveMonitor()
    if (monitor === null) {
      yield {
        type: 'finish',
        reason: { kind: 'error', failure: { message: 'MOSS: 未配置任何监控目标', code: 'moss-no-monitor' } },
      }
      return
    }
    const messages: MossStreamMessage[] = []
    if (typeof options.system === 'string' && options.system.length > 0) {
      messages.push({ role: 'system', content: options.system })
    }
    for (const message of options.messages) {
      messages.push(requestMessageToOpenAI(message))
    }
    const body: MossStreamingChatCompletionRequest = {
      model: options.model.length > 0 ? options.model : monitor.model,
      messages,
      max_tokens: typeof options.maxTokens === 'number' ? options.maxTokens : 1024,
      temperature: typeof options.temperature === 'number' ? options.temperature : 0.7,
      stream: true,
      stop: options.stop,
    }
    const upstream = new OpenAICompatibleAdapter(monitor)
    const controller = new AbortController()
    const onAbort = (): void => {
      controller.abort()
    }
    if (options.signal) {
      if (options.signal.aborted) controller.abort()
      else options.signal.addEventListener('abort', onAbort, { once: true })
    }
    let accumulated = ''
    let blockStarted = false
    try {
      for await (const event of upstream.streamChatCompletion({ body, signal: controller.signal })) {
        if (event.kind === 'delta') {
          if (!blockStarted) {
            blockStarted = true
            yield { type: 'block-start', index: 0, blockType: 'text' }
          }
          accumulated += event.text
          yield { type: 'text-delta', index: 0, text: event.text }
        } else if (event.kind === 'usage') {
          yield {
            type: 'usage',
            usage: {
              inputTokens: event.usage.prompt_tokens,
              outputTokens: event.usage.completion_tokens,
              totalTokens: event.usage.total_tokens,
            },
          }
        } else if (event.kind === 'finish') {
          if (blockStarted) {
            yield { type: 'block-end', index: 0, block: { type: 'text', text: accumulated } }
          }
          yield {
            type: 'finish',
            reason: event.reason === 'tool_calls' ? { kind: 'tool-calls' } : { kind: 'stop' },
          }
          return
        } else {
          yield {
            type: 'finish',
            reason: { kind: 'error', failure: { message: event.message, code: 'moss-upstream-error' } },
          }
          return
        }
      }
      if (blockStarted) {
        yield { type: 'block-end', index: 0, block: { type: 'text', text: accumulated } }
      }
      yield { type: 'finish', reason: { kind: 'stop' } }
    } finally {
      if (options.signal) options.signal.removeEventListener('abort', onAbort)
    }
  }
}

/* ------------------------------ 监控服务 ------------------------------ */

function mossHash(input: string): string {
  let hash = 5381
  for (let index = 0; index < input.length; index += 1) {
    hash = ((hash << 5) + hash + input.charCodeAt(index)) | 0
  }
  return (hash >>> 0).toString(16)
}

function monitorId(config: MossMonitorConfig): string {
  return `moss-${mossHash(`${config.baseURL}|${config.model}`)}`
}

class MossMonitorService extends Service {
  // 【修复 1】去掉 as const，使用普通的字符串数组
  static inject = ['llm']

  // 【修复 2】去掉 private readonly，防止和基类的 logger 冲突
  private readonly snapshots = new Map<string, MossQuotaSnapshot>()
  // 【修复 3】把数组类型改为泛型，或直接用闭包包装
  private readonly pollingDisposers: Array<() => void> = []
  private readonly llmDisposers: Array<() => void> = []

  constructor(ctx: Context, public config: MossMonitorPluginConfig) {
    super(ctx, 'mossMonitor')
    // 这里直接用基类的 logger，不再重新声明
    this.logger.info('MOSS 额度监控服务已实例化')
  }

  async start(): Promise<void> {
    this.registerLlmProvider()
    await this.refreshAll()
    this.startPolling()
    this.logger.info(`MOSS 额度监控台已启动，监控目标：${this.config.monitors.length} 个`)
  }

  async stop(): Promise<void> {
    for (const dispose of this.pollingDisposers) dispose()
    this.pollingDisposers.length = 0
    for (const dispose of this.llmDisposers) dispose()
    this.llmDisposers.length = 0
  }

  private primaryMonitor(): MossMonitorConfig | null {
    const monitors = this.config.monitors
    return monitors.length > 0 ? monitors[0] ?? null : null
  }

  private registerLlmProvider(): void {
    const llm = (this.ctx as any).llm
    if (!llm) {
      this.logger.warn('未检测到 llm 服务，Provider 注册已跳过（额度监控不受影响）')
      return
    }
    const adapter = new MossOpenAiAdapter(() => this.primaryMonitor(), this.logger)
    
    // 【修复 4】推入包装过后的闭包函数，避免类型冲突
    this.llmDisposers.push(() => llm.registerAdapter([MOSS_PROVIDER_ID], adapter).dispose())

    const entries: readonly LlmConfigurableProvider[] = [
      {
        provider: MOSS_PROVIDER_ID,
        displayName: 'MOSS OpenAI Compatible',
        settingsNs: 'moss-monitor',
        settingsPath: ['monitors'],
        defaultBaseURL: 'https://api.openai.com',
      },
    ]
    this.llmDisposers.push(() => llm.registerConfigurableProviders(entries).dispose())

    this.llmDisposers.push(() => llm.registerModelDiscovery('moss-monitor', async (request: LlmModelDiscoveryRequest, signal?: AbortSignal) => {
      return this.discoverModels(request, signal)
    }).dispose())
    
    this.logger.info(`LLM Provider 已注册：id=${MOSS_PROVIDER_ID} api=${MOSS_PROVIDER_API}`)
  }

  private async discoverModels(
    request: LlmModelDiscoveryRequest,
    signal?: AbortSignal,
  ): Promise<readonly LlmDiscoveredModel[]> {
    const primary = this.primaryMonitor()
    const baseURL = typeof request.baseURL === 'string' && request.baseURL.length > 0 ? request.baseURL : primary !== null ? primary.baseURL : ''
    const apiKey = typeof request.apiKey === 'string' && request.apiKey.length > 0 ? request.apiKey : primary !== null ? primary.apiKey : ''
    if (baseURL.length === 0) return []
    const draft: MossMonitorConfig = {
      protocol: MOSS_PROVIDER_API,
      baseURL,
      apiKey,
      model: primary !== null ? primary.model : '',
      label: primary?.label ?? 'discovery',
      balancePath: primary?.balancePath ?? MOSS_DEFAULT_BALANCE_PATH,
      enablePolling: false,
      pollingInterval: MOSS_DEFAULT_POLLING_INTERVAL,
      alertThreshold: primary?.alertThreshold ?? MOSS_DEFAULT_ALERT_THRESHOLD,
      probeMaxTokens: MOSS_DEFAULT_PROBE_MAX_TOKENS,
      requestTimeout: MOSS_DEFAULT_REQUEST_TIMEOUT,
    }
    const upstream = new OpenAICompatibleAdapter(draft)
    const ids = await upstream.fetchModels(signal)
    return ids.map((id) => {
      const model: LlmDiscoveredModel = { id }
      return model
    })
  }

   private startPolling(): void {
    for (const monitor of this.config.monitors) {
      if (!monitor.enablePolling) continue
      const interval = monitor.pollingInterval > 0 ? monitor.pollingInterval : MOSS_DEFAULT_POLLING_INTERVAL
      
      // 这里的 timer 实际上就是一个 () => void 类型的取消函数
      const timer = this.ctx.setInterval(() => {
        void this.refreshOne(monitor)
      }, interval)
      
      // 直接 push 进去即可
      this.pollingDisposers.push(timer)
    }
  }
  async refreshOne(config: MossMonitorConfig): Promise<MossQuotaSnapshot> {
    const id = monitorId(config)
    const upstream = new OpenAICompatibleAdapter(config)
    let used = 0
    let total = 0
    let remaining = 0
    let usedPercent = -1
    let status: MossCardStatus = 'pending'
    let message = ''
    const quota: MossBillingQuota | null = await upstream.fetchQuota()
    if (quota !== null) {
      used = quota.used
      total = quota.total
      remaining = quota.remaining
      usedPercent = total > 0 ? Math.round((used / total) * 10000) / 100 : -1
      const remainingPercent = 100 - usedPercent
      status = remainingPercent <= config.alertThreshold ? 'warning' : 'ok'
      message = `额度来源：${quota.source}`
    } else {
      const probe = await upstream.probe()
      if (probe.ok) {
        status = 'ok'
        const tokens = probe.usage !== null ? probe.usage.total_tokens : 0
        message = `连通正常（${probe.latencyMs}ms，${tokens} tokens），上游未提供计费接口`
      } else {
        status = 'error'
        message = probe.error ?? '未知错误'
      }
    }
    const snapshot: MossQuotaSnapshot = {
      id,
      label: config.label.length > 0 ? config.label : config.model,
      protocol: config.protocol,
      baseURL: config.baseURL,
      model: config.model,
      used,
      total,
      remaining,
      usedPercent,
      status,
      message,
      updatedAt: Date.now(),
    }
    this.snapshots.set(id, snapshot)
    return snapshot
  }

  async refreshAll(): Promise<MossQuotaSnapshot[]> {
    const results: MossQuotaSnapshot[] = []
    for (const config of this.config.monitors) {
      try {
        results.push(await this.refreshOne(config))
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        this.logger.warn(`刷新 ${config.label} 失败：${message}`)
      }
    }
    return results
  }

  listSnapshots(): MossQuotaSnapshot[] {
    return Array.from(this.snapshots.values())
  }

  async refreshSnapshot(id: string): Promise<MossQuotaSnapshot | null> {
    for (const config of this.config.monitors) {
      if (monitorId(config) === id) {
        return this.refreshOne(config)
      }
    }
    return null
  }
}

/* ------------------------------ 配置 Schema ------------------------------ */

const monitorSchema = Schema.object({
  protocol: Schema.union(['openai-completions', 'openai', 'openai-responses'] as const).default('openai-completions'),
  label: Schema.string().default('MOSS'),
  baseURL: Schema.string().required(),
  apiKey: Schema.string().required().role('secret'),
  model: Schema.string().default('gpt-4o-mini'),
  balancePath: Schema.string().default(MOSS_DEFAULT_BALANCE_PATH),
  enablePolling: Schema.boolean().default(true),
  pollingInterval: Schema.number().default(MOSS_DEFAULT_POLLING_INTERVAL),
  alertThreshold: Schema.number().default(MOSS_DEFAULT_ALERT_THRESHOLD).min(0).max(100),
  probeMaxTokens: Schema.number().default(MOSS_DEFAULT_PROBE_MAX_TOKENS).min(1).max(64),
  requestTimeout: Schema.number().default(MOSS_DEFAULT_REQUEST_TIMEOUT).min(1000),
})

export const Config = Schema.object({
  monitors: Schema.array(monitorSchema).default([]),
}) as Schema<MossMonitorPluginConfig>

export const name = 'moss-monitor'

// 【修复 6】使用 as any 绕过 Cordis 极其严格的 overload 检查
export function apply(ctx: Context, config: MossMonitorPluginConfig): void {
  (ctx.plugin as any)(MossMonitorService, config)
}

declare module 'cordis' {
  interface Context {
    mossMonitor: MossMonitorService
  }
}