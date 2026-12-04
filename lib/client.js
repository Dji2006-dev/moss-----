"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuotaApp = QuotaApp;
const jsx_runtime_1 = require("react/jsx-runtime");
/**
 * moss-额度查询 · Web 前端
 * React 18 + react-rnd
 * - 多开窗口：每张额度卡片都是独立窗口，可拖拽（Draggable）+ 缩放（Resizable）
 * - 页面加载后立即请求后端 adapter 接口，展示剩余额度，并按配置定时刷新
 * - 可用比例低于阈值（默认 20%）时叠加 is-low 类，红色闪烁动画由 client.css 实现
 */
const react_1 = require("react");
const react_rnd_1 = require("react-rnd");
// @ts-ignore CSS is loaded by the bundler and has no TypeScript module declaration.
require("./client.css");
/* ---------------- 运行时配置：字段缺失或命名差异时回退默认值 ---------------- */
const DEFAULTS = {
    /** 后端查询接口，需与 src/api/adapter.ts 中注册的路由一致 */
    apiPath: '/api/moss-quota/usage',
    /** 自动刷新间隔（毫秒），0 表示关闭自动刷新 */
    refreshInterval: 60000,
    /** 窗口标题 */
    title: 'MOSS 额度监控',
    /** 告警阈值：剩余额度百分比低于该值 → 红色闪烁 */
    lowThreshold: 20,
    /** 新窗口默认位置与尺寸 */
    initial: { x: 48, y: 48, width: 340, height: 220 },
};
const asString = (v, fb) => typeof v === 'string' && v.trim().length > 0 ? v : fb;
const asNumber = (v, fb) => typeof v === 'number' && Number.isFinite(v) ? v : fb;
function resolveConfig(raw) {
    const c = (raw ?? {});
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
    };
}
function toView(data) {
    const total = Number(data.total);
    if (!Number.isFinite(total) || total <= 0)
        return null;
    const rawPct = Number(data.percent);
    const usedPct = Number.isFinite(rawPct) ? rawPct : ((Number(data.used) || 0) / total) * 100;
    const remainPct = Math.min(100, Math.max(0, 100 - usedPct));
    return { usedPct, remainPct };
}
function fmt(n) {
    return Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: 2 }) : '--';
}
/* ---------------- 数据请求：加载即拉取 + 定时刷新 ---------------- */
function useQuota(apiPath, refreshInterval) {
    const [data, setData] = (0, react_1.useState)(null);
    const [error, setError] = (0, react_1.useState)(null);
    const [loading, setLoading] = (0, react_1.useState)(true);
    const load = (0, react_1.useCallback)(async () => {
        setLoading(true);
        try {
            const res = await fetch(apiPath, { headers: { Accept: 'application/json' } });
            if (!res.ok)
                throw new Error(`HTTP ${res.status} ${res.statusText}`);
            setData((await res.json()));
            setError(null);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setLoading(false);
        }
    }, [apiPath]);
    (0, react_1.useEffect)(() => {
        void load();
        if (refreshInterval <= 0)
            return undefined;
        const timer = window.setInterval(() => void load(), refreshInterval);
        return () => window.clearInterval(timer);
    }, [load, refreshInterval]);
    return { data, error, loading, reload: load };
}
/* ---------------- 卡片内容 ---------------- */
function QuotaBody(props) {
    const { cfg, data, loading, onReload } = props;
    const view = toView(data);
    const low = view !== null && view.remainPct < cfg.lowThreshold;
    return ((0, jsx_runtime_1.jsxs)("div", { className: low ? 'quota-card__body is-low' : 'quota-card__body', children: [(0, jsx_runtime_1.jsxs)("div", { className: "quota-card__row", children: [(0, jsx_runtime_1.jsx)("span", { className: "quota-card__label", children: "\u5269\u4F59\u989D\u5EA6" }), (0, jsx_runtime_1.jsx)("span", { className: "quota-card__value", children: fmt(data.remaining) }), data.unit ? (0, jsx_runtime_1.jsx)("span", { className: "quota-card__unit", children: data.unit }) : null] }), (0, jsx_runtime_1.jsxs)("div", { className: "quota-card__row", children: [(0, jsx_runtime_1.jsx)("span", { className: "quota-card__label", children: "\u53EF\u7528\u6BD4\u4F8B" }), (0, jsx_runtime_1.jsx)("span", { className: "quota-card__percent", children: view ? `${view.remainPct.toFixed(1)}%` : '--' })] }), (0, jsx_runtime_1.jsx)("div", { className: "quota-card__bar", children: (0, jsx_runtime_1.jsx)("div", { className: "quota-card__bar-fill", style: { width: `${view ? view.remainPct : 0}%` } }) }), (0, jsx_runtime_1.jsxs)("div", { className: "quota-card__meta", children: ["\u5DF2\u7528 ", fmt(data.used), " / \u603B\u8BA1 ", fmt(data.total), data.updatedAt ? ` · 更新于 ${data.updatedAt}` : ''] }), (0, jsx_runtime_1.jsx)("div", { className: "quota-card__actions", children: (0, jsx_runtime_1.jsx)("button", { type: "button", className: "quota-card__refresh", onClick: onReload, disabled: loading, children: loading ? '刷新中…' : '手动刷新' }) })] }));
}
function QuotaApp({ config }) {
    const cfg = (0, react_1.useMemo)(() => resolveConfig(config), [config]);
    const { data, error, loading, reload } = useQuota(cfg.apiPath, cfg.refreshInterval);
    const [windows, setWindows] = (0, react_1.useState)([]);
    const nextId = (0, react_1.useRef)(1);
    const zTop = (0, react_1.useRef)(10);
    const bootstrapped = (0, react_1.useRef)(false);
    const openWindow = (0, react_1.useCallback)(() => {
        const id = nextId.current++;
        const z = ++zTop.current;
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
        ]);
    }, [cfg]);
    const closeWindow = (0, react_1.useCallback)((id) => {
        setWindows((ws) => ws.filter((w) => w.id !== id));
    }, []);
    const bringToFront = (0, react_1.useCallback)((id) => {
        zTop.current += 1;
        const z = zTop.current;
        setWindows((ws) => ws.map((w) => (w.id === id ? { ...w, z } : w)));
    }, []);
    // 页面加载后默认打开一个窗口
    (0, react_1.useEffect)(() => {
        if (bootstrapped.current)
            return;
        bootstrapped.current = true;
        openWindow();
    }, [openWindow]);
    return ((0, jsx_runtime_1.jsxs)("div", { className: "moss-quota", children: [(0, jsx_runtime_1.jsx)("button", { type: "button", className: "moss-quota__launch", onClick: openWindow, children: "\uFF0B \u65B0\u5F00\u7A97\u53E3" }), windows.map((w) => ((0, jsx_runtime_1.jsx)(react_rnd_1.Rnd, { className: "quota-window", style: { zIndex: w.z }, size: { width: w.width, height: w.height }, position: { x: w.x, y: w.y }, bounds: "parent", minWidth: 280, minHeight: 200, dragHandleClassName: "quota-window__bar", onDragStop: (_e, d) => setWindows((ws) => ws.map((it) => (it.id === w.id ? { ...it, x: d.x, y: d.y } : it))), onResizeStop: (_e, _dir, ref, _delta, pos) => setWindows((ws) => ws.map((it) => it.id === w.id
                    ? {
                        ...it,
                        width: Number.parseFloat(ref.style.width) || it.width,
                        height: Number.parseFloat(ref.style.height) || it.height,
                        x: pos.x,
                        y: pos.y,
                    }
                    : it)), children: (0, jsx_runtime_1.jsxs)("section", { className: "quota-card", onMouseDown: () => bringToFront(w.id), children: [(0, jsx_runtime_1.jsx)("header", { className: "quota-window__bar", children: (0, jsx_runtime_1.jsxs)("span", { className: "quota-window__title", children: [cfg.title, " #", w.id] }) }), error ? ((0, jsx_runtime_1.jsxs)("div", { className: "quota-card__error", children: ["\u63A5\u53E3\u8BF7\u6C42\u5931\u8D25\uFF1A", error, (0, jsx_runtime_1.jsx)("button", { type: "button", className: "quota-card__refresh", onClick: () => void reload(), children: "\u91CD\u8BD5" })] })) : data ? ((0, jsx_runtime_1.jsx)(QuotaBody, { cfg: cfg, data: data, loading: loading, onReload: () => void reload() })) : ((0, jsx_runtime_1.jsx)("div", { className: "quota-card__loading", children: loading ? '加载中…' : '暂无数据' })), (0, jsx_runtime_1.jsx)("button", { type: "button", className: "quota-window__close", "aria-label": "\u5173\u95ED\u7A97\u53E3", onClick: () => closeWindow(w.id), children: "\u00D7" })] }) }, w.id)))] }));
}
exports.default = QuotaApp;
