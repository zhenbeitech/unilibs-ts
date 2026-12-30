export { ApiError, type ApiErrorPayload } from './errors.js';
export { unwrap, defaultTransformResponse } from './normalizers.js';
export { buildRequestHeaders, type TenantContextSnapshot } from './context-headers.js';

// HttpAdapter 契约（任何 HTTP 库均可实现此接口）
export type {
  HttpAdapter,
  HttpAdapterHooks,
  HttpAdapterOptions,
  ApiRequestConfig,
  RequestHookContext,
  ResponseHookContext,
} from './http-adapter.js';
