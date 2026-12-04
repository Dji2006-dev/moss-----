"use strict";
/* ================================ MOSS Monitor :: Shared Types ================================ */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MOSS_DEFAULT_PROBE_MAX_TOKENS = exports.MOSS_DEFAULT_REQUEST_TIMEOUT = exports.MOSS_DEFAULT_ALERT_THRESHOLD = exports.MOSS_DEFAULT_POLLING_INTERVAL = exports.MOSS_DEFAULT_BALANCE_PATH = exports.MOSS_DEFAULT_PROTOCOL = void 0;
/* ------------------------------ 默认常量 ------------------------------ */
exports.MOSS_DEFAULT_PROTOCOL = 'openai-completions';
exports.MOSS_DEFAULT_BALANCE_PATH = '/v1/chat/completions';
exports.MOSS_DEFAULT_POLLING_INTERVAL = 10 * 60 * 1000; // 10 分钟
exports.MOSS_DEFAULT_ALERT_THRESHOLD = 20; // 低于 20% 触发红色闪烁
exports.MOSS_DEFAULT_REQUEST_TIMEOUT = 15 * 1000;
exports.MOSS_DEFAULT_PROBE_MAX_TOKENS = 1;
