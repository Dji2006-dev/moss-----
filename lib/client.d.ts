/**
 * moss-额度查询 · Web 前端
 * React 18 + react-rnd
 * - 多开窗口：每张额度卡片都是独立窗口，可拖拽（Draggable）+ 缩放（Resizable）
 * - 页面加载后立即请求后端 adapter 接口，展示剩余额度，并按配置定时刷新
 * - 可用比例低于阈值（默认 20%）时叠加 is-low 类，红色闪烁动画由 client.css 实现
 */
import type { MossMonitorPluginConfig } from './types';
import './client.css';
export interface QuotaAppProps {
    /** DSH 挂载时注入的插件配置（cordis.patch.yml ↔ src/types.ts） */
    config: MossMonitorPluginConfig;
}
declare function QuotaApp({ config }: QuotaAppProps): import("react/jsx-runtime").JSX.Element;
export { QuotaApp };
export default QuotaApp;
