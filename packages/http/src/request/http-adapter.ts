/**
 * HttpAdapter — HTTP 适配器公开契约
 *
 * 定义 HTTP 请求的统一接口，任何 HTTP 库（ky、axios、fetch 等）均可实现此接口。
 * 实现见 @zhenbei/unilibs-http（Fetch）与传输薄包 @zhenbei/unilibs-http-ky（ky）/ @zhenbei/unilibs-http-taro（Taro）。
 */

export interface ApiRequestConfig {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  params?: object;
  data?: unknown;
  headers?: Record<string, string>;
  auth?: boolean;
  responseType?: 'json' | 'text' | 'blob' | 'response';
  /** 跳过全局 transformRequest */
  skipTransform?: boolean;
  /** 跳过全局 transformResponse */
  skipTransformResponse?: boolean;
  /** 端点契约专用的请求转换；存在时优先于全局转换器 */
  transformRequest?: (data: unknown) => unknown;
  /** 端点契约专用的响应转换；存在时优先于全局转换器 */
  transformResponse?: <T>(data: unknown) => T;
}

export interface RequestHookContext {
  url: string;
  method: string;
  headers: Record<string, string>;
  data?: unknown;
}

export interface ResponseHookContext {
  status: number;
  headers: Record<string, string>;
  data?: unknown;
  /** 请求 URL（完整地址）：401 处理方据此区分登录端点（凭据错误）与业务 API（token 过期）。契约来源：家族 console 同名接口 */
  url?: string;
  /** 401 刷新后获得的新 token — adapter 内部决定如何重试 */
  _retryWithToken?: string | null;
}

export interface HttpAdapterHooks {
  beforeRequest?: (ctx: RequestHookContext) => RequestHookContext | void;
  afterResponse?: (ctx: ResponseHookContext) => ResponseHookContext | Promise<ResponseHookContext> | void;
}

export interface HttpAdapterOptions {
  baseUrl: string;
  hooks?: HttpAdapterHooks;
  transformRequest?: (data: unknown) => unknown;
  transformResponse?: <T>(data: unknown) => T;
  transformParams?: (params: object) => object;
  timeout?: number;
  retry?: { limit?: number; methods?: Array<string>; statusCodes?: Array<number> };
}

export interface HttpAdapter {
  request: <T = unknown>(endpoint: string, config: ApiRequestConfig) => Promise<T>;
  get: <T = unknown>(endpoint: string, params?: object, config?: Omit<ApiRequestConfig, 'method' | 'params'>) => Promise<T>;
  post: <T = unknown>(endpoint: string, data?: unknown, config?: Omit<ApiRequestConfig, 'method' | 'data'>) => Promise<T>;
  put: <T = unknown>(endpoint: string, data?: unknown, config?: Omit<ApiRequestConfig, 'method' | 'data'>) => Promise<T>;
  patch: <T = unknown>(endpoint: string, data?: unknown, config?: Omit<ApiRequestConfig, 'method' | 'data'>) => Promise<T>;
  delete: <T = unknown>(endpoint: string, config?: Omit<ApiRequestConfig, 'method'>) => Promise<T>;
}
