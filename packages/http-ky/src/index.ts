/**
 * @zhenbei/unilibs-http-ky —— HttpAdapter 的 ky v2 传输实现（传输库薄包）
 *
 * 分层（2026-10-12 方案二定稿）：契约在 @zhenbei/unilibs-utils（request 域）；
 * @zhenbei/unilibs-http 核心只留平台标准实现（fetch）+ 鉴权机器，零第三方传输依赖；
 * 第三方传输库一库一薄包，宿主用哪个装哪个——本包即 ky 侧。
 *
 * KyHttpAdapter：ky 实例经 ky.create() 配置 prefix/timeout/retry；
 * HttpAdapterHooks.beforeRequest 映射 ky hooks.beforeRequest（注入 auth + tenant
 * headers）；afterResponse 映射 ky hooks.afterResponse（401 刷新重试）；
 * HTTPError 转换为 ApiError。
 */

export * from './ky-adapter.js';
