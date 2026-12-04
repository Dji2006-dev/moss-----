/**
 * moss-额度查询 · Web 前端
 * React 18 + react-rnd
 * - 多开窗口：每张额度卡片都是独立窗口，可拖拽（Draggable）+ 缩放（Resizable）
 * - 页面加载后立即请求后端 adapter 接口，展示剩余额度，并按配置定时刷新
 * - 可用比例低于阈值（默认 20%）时叠加 is-low 类，红色闪烁动画由 client.css 实现
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Rnd } from 'react-rnd'

// 常规引入路径：src/client.tsx 与 src/types.ts 同级 → './types'
import type { MossMonitorConfig, MossMonitorPluginConfig } from './types'
// @ts-ignore CSS is loaded by the bundler and has no TypeScript module declaration.
import './client.css'

/* ---------------- 运行时配置：字段缺失或命名差异时回退默认值 ---------------- */

const DEFAULTS = {
  /** 后端查询接口，需与 src/api/adapter.ts 中注册的路由一致 */
  apiPath: '/api/moss-quota/usage',
  /** 自动刷新间隔（毫秒），0 表示关闭自动刷新 */
  refreshInterval: 60_000,
  /** 窗口标题 */
  title: 'MOSS 额度监控',
  /** 告警阈值：剩余额度百分比低于该值 → 红色闪烁 */
  lowThreshold: 20,
  /** 新窗口默认位置与尺寸 */
  initial: { x: 48, y: 48, width: 340, height: 220 },
}

type ResolvedConfig = typeof DEFAULTS

const asString = (v: unknown, fb: string): string =>
  typeof v === 'string' && v.trim().length > 0 ? v : fb

const asNumber = (v: unknown, fb: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fb

function resolveConfig(raw?: MossMonitorPluginConfig): ResolvedConfig {
  const c = (raw ?? {}) as unknown as Record<string, unknown>
  return {
    apiPath: asString(c.apiPath, DEFAULTS.apiPath),
    refreshInterval: Math.max(0, asNumber(c.refreshInterval, DEFAULTS.refreshInterval)),
    title: asString(c.title, DEFAULTS.title),
    lowThreshold: asNumber(c.lowThreshold, DEFAULTS.lowThreshold),
    initial: {
      x: asNumber(c.x, DEFAULTS.initial.x),
      y: asNumber(c.y, DEFAULTS.initial.y),
      width: Math.max(280, asNumber(c.width, DEFAULTS.initial.width)),
      height: Math.max(200, asNumber(c.height, DEFAULTS.initial.height)),
    },
  }
}

/* ---------------- 后端数据模型 ---------------- */

interface QuotaUsage {
  /** 总额度 */
  total: number
  /** 已使用 */
  used: number
  /** 剩余额度 */
  remaining: number
  /** 已用百分比（后端提供则优先，否则前端按 used / total 计算） */
  percent?: number
  /** 额度单位，如 USD / tokens */
  unit?: string
  /** 服务端统计时间 */
  updatedAt?: string
}

interface QuotaView {
  usedPct: number
  remainPct: number
}

function toView(data: QuotaUsage): QuotaView | null {
  const total = Number(data.total)
  if (!Number.isFinite(total) || total <= 0) return null
  const rawPct = Number(data.percent)
  const usedPct = Number.isFinite(rawPct) ? rawPct : ((Number(data.used) || 0) / total) * 100
  const remainPct = Math.min(100, Math.max(0, 100 - usedPct))
  return { usedPct, remainPct }
}

function fmt(n: number): string {
  return Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: 2 }) : '--'
}

/* ---------------- 数据请求：加载即拉取 + 定时刷新 ---------------- */

function useQuota(apiPath: string, refreshInterval: number) {
  const [data, setData] = useState<QuotaUsage | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(apiPath, { headers: { Accept: 'application/json' } })
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`)
      setData((await res.json()) as QuotaUsage)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [apiPath])

  useEffect(() => {
    void load()
    if (refreshInterval <= 0) return undefined
    const timer = window.setInterval(() => void load(), refreshInterval)
    return () => window.clearInterval(timer)
  }, [load, refreshInterval])

  return { data, error, loading, reload: load }
}

/* ---------------- 卡片内容 ---------------- */

function QuotaBody(props: {
  cfg: ResolvedConfig
  data: QuotaUsage
  loading: boolean
  onReload: () => void
}) {
  const { cfg, data, loading, onReload } = props
  const view = toView(data)
  const low = view !== null && view.remainPct < cfg.lowThreshold

  return (
    <div className={low ? 'quota-card__body is-low' : 'quota-card__body'}>
      <div className="quota-card__row">
        <span className="quota-card__label">剩余额度</span>
        <span className="quota-card__value">{fmt(data.remaining)}</span>
        {data.unit ? <span className="quota-card__unit">{data.unit}</span> : null}
      </div>

      <div className="quota-card__row">
        <span className="quota-card__label">可用比例</span>
        <span className="quota-card__percent">
          {view ? `${view.remainPct.toFixed(1)}%` : '--'}
        </span>
      </div>

      <div className="quota-card__bar">
        <div
          className="quota-card__bar-fill"
          style={{ width: `${view ? view.remainPct : 0}%` }}
        />
      </div>

      <div className="quota-card__meta">
        已用 {fmt(data.used)} / 总计 {fmt(data.total)}
        {data.updatedAt ? ` · 更新于 ${data.updatedAt}` : ''}
      </div>

      <div className="quota-card__actions">
        <button
          type="button"
          className="quota-card__refresh"
          onClick={onReload}
          disabled={loading}
        >
          {loading ? '刷新中…' : '手动刷新'}
        </button>
      </div>
    </div>
  )
}

/* ---------------- 多窗口管理（react-rnd：Draggable + Resizable） ---------------- */

interface QuotaWindow {
  id: number
  x: number
  y: number
  width: number
  height: number
  z: number
}

export interface QuotaAppProps {
  /** DSH 挂载时注入的插件配置（cordis.patch.yml ↔ src/types.ts） */
  config: MossMonitorPluginConfig
}

function QuotaApp({ config }: QuotaAppProps) {
  const cfg = useMemo(() => resolveConfig(config), [config])
  const { data, error, loading, reload } = useQuota(cfg.apiPath, cfg.refreshInterval)

  const [windows, setWindows] = useState<QuotaWindow[]>([])
  const nextId = useRef(1)
  const zTop = useRef(10)
  const bootstrapped = useRef(false)

  const openWindow = useCallback(() => {
    const id = nextId.current++
    const z = ++zTop.current
    setWindows((ws) => [
      ...ws,
      {
        id,
        z,
        x: cfg.initial.x + (ws.length % 6) * 32,
        y: cfg.initial.y + (ws.length % 6) * 32,
        width: cfg.initial.width,
        height: cfg.initial.height,
      },
    ])
  }, [cfg])

  const closeWindow = useCallback((id: number) => {
    setWindows((ws) => ws.filter((w) => w.id !== id))
  }, [])

  const bringToFront = useCallback((id: number) => {
    zTop.current += 1
    const z = zTop.current
    setWindows((ws) => ws.map((w) => (w.id === id ? { ...w, z } : w)))
  }, [])

  // 页面加载后默认打开一个窗口
  useEffect(() => {
    if (bootstrapped.current) return
    bootstrapped.current = true
    openWindow()
  }, [openWindow])

  return (
    <div className="moss-quota">
      <button type="button" className="moss-quota__launch" onClick={openWindow}>
        ＋ 新开窗口
      </button>

      {windows.map((w) => (
        <Rnd
          key={w.id}
          className="quota-window"
          style={{ zIndex: w.z }}
          size={{ width: w.width, height: w.height }}
          position={{ x: w.x, y: w.y }}
          bounds="parent"
          minWidth={280}
          minHeight={200}
          dragHandleClassName="quota-window__bar"
          onDragStop={(_e, d) =>
            setWindows((ws) =>
              ws.map((it) => (it.id === w.id ? { ...it, x: d.x, y: d.y } : it)),
            )
          }
          onResizeStop={(_e, _dir, ref, _delta, pos) =>
            setWindows((ws) =>
              ws.map((it) =>
                it.id === w.id
                  ? {
                      ...it,
                      width: Number.parseFloat(ref.style.width) || it.width,
                      height: Number.parseFloat(ref.style.height) || it.height,
                      x: pos.x,
                      y: pos.y,
                    }
                  : it,
              ),
            )
          }
        >
          <section className="quota-card" onMouseDown={() => bringToFront(w.id)}>
            <header className="quota-window__bar">
              <span className="quota-window__title">
                {cfg.title} #{w.id}
              </span>
            </header>

            {error ? (
              <div className="quota-card__error">
                接口请求失败：{error}
                <button
                  type="button"
                  className="quota-card__refresh"
                  onClick={() => void reload()}
                >
                  重试
                </button>
              </div>
            ) : data ? (
              <QuotaBody cfg={cfg} data={data} loading={loading} onReload={() => void reload()} />
            ) : (
              <div className="quota-card__loading">{loading ? '加载中…' : '暂无数据'}</div>
            )}

            <button
              type="button"
              className="quota-window__close"
              aria-label="关闭窗口"
              onClick={() => closeWindow(w.id)}
            >
              ×
            </button>
          </section>
        </Rnd>
      ))}
    </div>
  )
}

export { QuotaApp }
export default QuotaApp