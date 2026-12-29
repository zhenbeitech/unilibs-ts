/**
 * @zhenbei/unilibs-http —— HttpAdapter 传输层实现集
 *
 * 契约（HttpAdapter/HttpAdapterOptions/ApiError 等）在 @zhenbei/unilibs-utils（request 域，根入口可达），
 * 本包 = 平台标准实现 + 鉴权机器（2026-10-12 全家族单一导出：子路径口退役，全符号根入口
 * 可达；0.7.0 起零第三方传输依赖——传输库薄包化，用哪个装哪个）：
 * - FetchHttpAdapter：globalThis.fetch，Web 平台标准 API，本包默认传输实现
 * - LocalTokenStorage：B 端 token 的 localStorage 存取（键名/存储宿主注入）
 * - createAuthHooks：401 单飞刷新 + Bearer 注入（端口注入宿主差异）
 * - createTokenManager：token 存取 + 主动单飞刷新契约（回调端口形态宿主用）
 * - consumeSseStream：text/event-stream 帧解析（SSE 事件流的家族正本）
 *
 * TaroHttpAdapter / TaroTokenStorage（0.6.0 起归平台伴随包 @zhenbei/unilibs-http-taro）：
 * 其依赖 virtual:taro/api 仅 Taro 编译工具链可解析，静态入根出口会让 web 消费方
 * 类型/打包/测试三面全炸。平台实现归平台包（对齐 ui-kit-antd/ui-kit-taro 先例），
 * Taro 宿主安装 @zhenbei/unilibs-http-taro；web 宿主图里物理无 taro。
 *
 * 分层纪律：本包不 import 任何宿主包；mock/fixture 类演示适配器归宿主（产品数据）。
 */

export * from './auth-hooks.js';
export * from './local-token-storage.js';
export * from './sse.js';
export * from './token-manager.js';
export { FetchHttpAdapter } from './fetch-adapter.js';
export type { ApiError } from '@zhenbei/unilibs-utils';
export type { ApiRequestConfig, HttpAdapter, HttpAdapterOptions } from '@zhenbei/unilibs-utils';
