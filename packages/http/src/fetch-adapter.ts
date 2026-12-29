/**
 * FetchHttpAdapter — 基于 globalThis.fetch 的 HttpAdapter 实现
 *
 * 从家族 HttpClient 早期实现迁移而来，核心变化：
 * - 不再有 fetchWithAuth + refreshTokenQueue（由 hooks 处理 401 刷新）
 * - 401 时触发 afterResponse hook，通过 _retryWithToken 字段决定是否重试
 * - beforeRequest hook 注入 auth + tenant headers
 * - skipTransform / skipTransformResponse 替代旧的 transformRequest:false / transformResponse:false
 * - timeout / retry 契约字段与 KyHttpAdapter 平权（0.7.1 起）：AbortSignal.timeout
 *   强制超时；瞬时错误（默认 GET × 408/429/5xx）按 retry.limit 循环重试
 */

import { ApiError } from '@zhenbei/unilibs-utils';
import type { ApiRequestConfig, HttpAdapter, HttpAdapterOptions, RequestHookContext, ResponseHookContext } from '@zhenbei/unilibs-utils';

// ─── 内部辅助函数 ──────────────────────────────────────────────

function toQueryString(params: object): string {
  const searchParams = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') {
      return;
    }

    if (Array.isArray(value)) {
      value.forEach((item) => searchParams.append(key, String(item)));
      return;
    }

    searchParams.set(key, String(value));
  });

  return searchParams.toString();
}

async function parseResponseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text.trim()) {
    return undefined;
  }

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// ─── FetchHttpAdapter ─────────────────────────────────────────

export class FetchHttpAdapter implements HttpAdapter {
  private readonly baseUrl: string;
  private readonly options: HttpAdapterOptions;
  private readonly retry: { limit: number; methods: Array<string>; statusCodes: Array<number> };

  constructor(options: HttpAdapterOptions) {
    this.baseUrl = options.baseUrl;
    this.options = options;

    // 契约的 retry 三字段皆可省略，此处归一为满员形状（默认面对齐 ky：GET × 408/429/5xx × 2）
    const retry = options.retry ?? {};
    this.retry = {
      limit: retry.limit ?? 2,
      methods: retry.methods ?? ['get'],
      statusCodes: retry.statusCodes ?? [408, 429, 500, 502, 503],
    };
  }

  // ─── 便捷方法 ────────────────────────────────────────────

  async get<T = unknown>(endpoint: string, params?: object, config?: Omit<ApiRequestConfig, 'method' | 'params'>): Promise<T> {
    return this.request<T>(endpoint, { ...config, method: 'GET', params });
  }

  async post<T = unknown>(endpoint: string, data?: unknown, config?: Omit<ApiRequestConfig, 'method' | 'data'>): Promise<T> {
    return this.request<T>(endpoint, { ...config, method: 'POST', data });
  }

  async put<T = unknown>(endpoint: string, data?: unknown, config?: Omit<ApiRequestConfig, 'method' | 'data'>): Promise<T> {
    return this.request<T>(endpoint, { ...config, method: 'PUT', data });
  }

  async patch<T = unknown>(endpoint: string, data?: unknown, config?: Omit<ApiRequestConfig, 'method' | 'data'>): Promise<T> {
    return this.request<T>(endpoint, { ...config, method: 'PATCH', data });
  }

  async delete<T = unknown>(endpoint: string, config?: Omit<ApiRequestConfig, 'method'>): Promise<T> {
    return this.request<T>(endpoint, { ...config, method: 'DELETE' });
  }

  // ─── 核心请求 ────────────────────────────────────────────

  async request<T = unknown>(endpoint: string, config: ApiRequestConfig = {}): Promise<T> {
    const { response, finalConfig } = await this.fetchWithRetry(endpoint, config);
    return this.readResponse<T>(response, finalConfig);
  }

  // ─── 请求 + 401 重试 ────────────────────────────────────

  private async fetchWithRetry(endpoint: string, config: ApiRequestConfig): Promise<{ response: Response; finalConfig: ApiRequestConfig }> {
    const response = await this.fetchWithTransientRetry(endpoint, config);

    // 非 401 → 直接返回
    if (response.status !== 401) {
      return { response, finalConfig: config };
    }

    // 401 → 触发 afterResponse hook，让上层注入 _retryWithToken。
    // clone 必须发生在任何读体之前：hook 消费 clone 体，原体留给无重试路径的
    // readResponse 错误解析——否则二次 text() 命中「body 已读尽」TypeError，
    // 401 裸错误体（凭据错误/刷新失效）永远无法以 ApiError 形态到达页面。
    const hookBody = await parseResponseBody(response.clone());
    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key] = value;
    });

    const afterCtx: ResponseHookContext = {
      status: response.status,
      headers: responseHeaders,
      data: hookBody,
      url: response.url,
    };

    const hookResult = await this.options.hooks?.afterResponse?.(afterCtx);

    // hook 返回了 _retryWithToken → 用新 token 重试一次
    if (hookResult?.['_retryWithToken']) {
      const retryConfig: ApiRequestConfig = {
        ...config,
        headers: {
          ...config.headers,
          Authorization: `Bearer ${hookResult['_retryWithToken']}`,
        },
      };
      const retryResponse = await this.fetchOnce(endpoint, retryConfig);
      return { response: retryResponse, finalConfig: retryConfig };
    }

    // hook 未提供重试 token → 返回原始 401 响应（readResponse 会抛 ApiError）
    return { response, finalConfig: config };
  }

  // ─── 瞬时错误重试（5xx/408/429，对齐 ky 默认面；无退避的最小实现） ───

  private async fetchWithTransientRetry(endpoint: string, config: ApiRequestConfig): Promise<Response> {
    const method = (config.method ?? 'GET').toLowerCase();
    const maxAttempts = 1 + this.retry.limit;
    let response = await this.fetchOnce(endpoint, config);

    for (let attempt = 1; attempt < maxAttempts; attempt++) {
      const retriable = !response.ok && this.retry.methods.includes(method) && this.retry.statusCodes.includes(response.status);
      if (!retriable) break;
      response = await this.fetchOnce(endpoint, config);
    }

    return response;
  }

  // ─── 单次 fetch ──────────────────────────────────────────

  private async fetchOnce(endpoint: string, config: ApiRequestConfig): Promise<Response> {
    const method = config.method ?? 'GET';
    let url = `${this.baseUrl}${endpoint}`;

    // 拼接 query string
    if (config.params && Object.keys(config.params).length > 0) {
      const params = this.options.transformParams?.(config.params) ?? config.params;
      const queryString = toQueryString(params);
      if (queryString) {
        url += `?${queryString}`;
      }
    }

    // 构建初始 headers
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(config.headers ?? {}),
    };

    // 构建请求体
    const requestData = config.skipTransform
      ? config.data
      : (config.transformRequest?.(config.data) ?? this.options.transformRequest?.(config.data) ?? config.data);
    const body = requestData === undefined ? undefined : JSON.stringify(requestData);

    // 构建 beforeRequest hook context
    const beforeCtx: RequestHookContext = {
      url,
      method,
      headers,
      data: requestData,
    };

    // 触发 beforeRequest hook → 注入 auth / tenant headers
    const hookedCtx = this.options.hooks?.beforeRequest?.(beforeCtx) ?? beforeCtx;

    return globalThis.fetch(hookedCtx.url, {
      method: hookedCtx.method,
      headers: hookedCtx.headers,
      body,
      cache: method === 'GET' ? 'no-cache' : undefined,
      // 契约 timeout（默认 30s，对齐 ky）：超时以 AbortError/TimeoutError 抛出，
      // 由调用方按网络异常处理——与 ky 的 TimeoutError 同类。老环境（jsdom /
      // 旧浏览器）无 AbortSignal.timeout 时退化为不限时（消费仓同款守卫）
      signal:
        typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(this.options.timeout ?? 30_000)
          : undefined,
    });
  }

  // ─── 响应读取 ────────────────────────────────────────────

  private async readResponse<T>(response: Response, config: ApiRequestConfig): Promise<T> {
    if (!response.ok) {
      const rawError = await parseResponseBody(response);
      throw new ApiError(response.status, rawError);
    }

    if (config.responseType === 'response') {
      return response as T;
    }

    if (response.status === 204) {
      return undefined as T;
    }

    if (config.responseType === 'blob') {
      return (await response.blob()) as T;
    }

    if (config.responseType === 'text') {
      return (await response.text()) as T;
    }

    const raw = await parseResponseBody(response);

    if (config.skipTransformResponse) {
      return raw as T;
    }

    return config.transformResponse?.<T>(raw) ?? this.options.transformResponse?.<T>(raw) ?? (raw as T);
  }
}
