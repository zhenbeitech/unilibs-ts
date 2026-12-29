/**
 * KyHttpAdapter — 基于 ky v2 的 HttpAdapter 实现
 *
 * ky 实例通过 ky.create() 创建，配置 prefix、timeout、retry。
 * HttpAdapterHooks.beforeRequest 映射到 ky hooks.beforeRequest（注入 auth + tenant headers）。
 * HttpAdapterHooks.afterResponse 映射到 ky hooks.afterResponse（401 刷新重试在 ky 内处理）。
 * ky 的 HTTPError 转换为 ApiError。
 */

import ky, { isHTTPError } from 'ky';
import { ApiError } from '@zhenbei/unilibs-utils';
import type { KyInstance, Options as KyOptions } from 'ky';
import type { ApiRequestConfig, HttpAdapter, HttpAdapterOptions, RequestHookContext, ResponseHookContext } from '@zhenbei/unilibs-utils';

// ─── 辅助：将 ky Headers 转为 plain object ─────────────────

function headersToRecord(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => {
    result[key] = value;
  });
  return result;
}

// ─── KyHttpAdapter ───────────────────────────────────────────

export class KyHttpAdapter implements HttpAdapter {
  private readonly kyInstance: KyInstance;
  private readonly options: HttpAdapterOptions;

  constructor(options: HttpAdapterOptions) {
    this.options = options;

    // ─── 构建 ky hooks ──────────────────────────────────
    const beforeRequestHooks: NonNullable<KyOptions['hooks']>['beforeRequest'] = [];
    const afterResponseHooks: NonNullable<KyOptions['hooks']>['afterResponse'] = [];

    // beforeRequest: 注入 auth + tenant headers
    if (options.hooks?.beforeRequest) {
      const adapterBeforeRequest = options.hooks.beforeRequest;

      beforeRequestHooks.push(async ({ request }) => {
        const ctx: RequestHookContext = {
          url: request.url,
          method: request.method,
          headers: headersToRecord(request.headers),
        };

        const hookedCtx = adapterBeforeRequest(ctx) ?? ctx;

        for (const [key, value] of Object.entries(hookedCtx.headers)) {
          request.headers.set(key, value);
        }
      });
    }

    // afterResponse: 401 刷新重试
    if (options.hooks?.afterResponse) {
      const adapterAfterResponse = options.hooks.afterResponse;
      afterResponseHooks.push(async ({ request, response }) => {
        if (response.status !== 401) return undefined;

        // 解析 401 响应体
        let responseBody: unknown;
        try {
          const cloned = response.clone();
          try {
            responseBody = await cloned.json();
          } catch {
            responseBody = await cloned.text();
          }
        } catch {
          responseBody = undefined;
        }

        const afterCtx: ResponseHookContext = {
          status: response.status,
          headers: headersToRecord(response.headers),
          data: responseBody,
          url: request.url,
        };

        const hookResult = await adapterAfterResponse(afterCtx);
        if (hookResult?.['_retryWithToken']) {
          const headers = new Headers(request.headers);
          headers.set('Authorization', `Bearer ${hookResult['_retryWithToken']}`);
          return ky.retry({ request: new Request(request, { headers }) });
        }

        return undefined;
      });
    }

    // ─── 创建 ky 实例 ──────────────────────────────────
    // throwHttpErrors 策略：
    // - 5xx → ky 自动抛 HTTPError 并触发 retry（transient errors 自动重试）
    // - 4xx → ky 不抛 HTTPError，由 processResponse 抛 ApiError
    // - 401 → 由 afterResponse hook 处理刷新重试
    // 使用函数形式：(status) => status >= 500，仅 5xx 触发 HTTPError + retry
    this.kyInstance = ky.create({
      prefix: options.baseUrl,
      throwHttpErrors: (status: number) => status >= 500,
      timeout: options.timeout ?? 30_000,
      retry: options.retry ?? { limit: 2, methods: ['get'], statusCodes: [408, 429, 500, 502, 503] },
      hooks: {
        beforeRequest: beforeRequestHooks,
        afterResponse: afterResponseHooks,
      },
    });
  }

  // ─── 便捷方法 ────────────────────────────────────────────

  async get<T = unknown>(endpoint: string, params?: object, config?: Omit<ApiRequestConfig, 'method' | 'params'>): Promise<T> {
    const searchParams = this.buildSearchParams(params);
    const kyOptions: KyOptions = { searchParams, ...this.buildKyOptionsFromConfig(config) };
    const response = await this.kyInstance.get(endpoint, kyOptions);
    return this.processResponse<T>(response, { ...config, method: 'GET' });
  }

  async post<T = unknown>(endpoint: string, data?: unknown, config?: Omit<ApiRequestConfig, 'method' | 'data'>): Promise<T> {
    const processedData = this.processRequestData(data, config);
    const kyOptions: KyOptions = {
      ...this.buildKyOptionsFromConfig(config),
      ...(processedData !== undefined ? { json: processedData } : {}),
    };
    const response = await this.kyInstance.post(endpoint, kyOptions);
    return this.processResponse<T>(response, { ...config, method: 'POST', data });
  }

  async put<T = unknown>(endpoint: string, data?: unknown, config?: Omit<ApiRequestConfig, 'method' | 'data'>): Promise<T> {
    const processedData = this.processRequestData(data, config);
    const kyOptions: KyOptions = {
      ...this.buildKyOptionsFromConfig(config),
      ...(processedData !== undefined ? { json: processedData } : {}),
    };
    const response = await this.kyInstance.put(endpoint, kyOptions);
    return this.processResponse<T>(response, { ...config, method: 'PUT', data });
  }

  async patch<T = unknown>(endpoint: string, data?: unknown, config?: Omit<ApiRequestConfig, 'method' | 'data'>): Promise<T> {
    const processedData = this.processRequestData(data, config);
    const kyOptions: KyOptions = {
      ...this.buildKyOptionsFromConfig(config),
      ...(processedData !== undefined ? { json: processedData } : {}),
    };
    const response = await this.kyInstance.patch(endpoint, kyOptions);
    return this.processResponse<T>(response, { ...config, method: 'PATCH', data });
  }

  async delete<T = unknown>(endpoint: string, config?: Omit<ApiRequestConfig, 'method'>): Promise<T> {
    const processedData = this.processRequestData(config?.data, config);
    const kyOptions: KyOptions = {
      ...this.buildKyOptionsFromConfig(config),
      ...(processedData !== undefined ? { json: processedData } : {}),
    };
    const response = await this.kyInstance.delete(endpoint, kyOptions);
    return this.processResponse<T>(response, { ...config, method: 'DELETE' });
  }

  // ─── 核心请求 ────────────────────────────────────────────

  async request<T = unknown>(endpoint: string, config: ApiRequestConfig = {}): Promise<T> {
    const method = config.method ?? 'GET';
    const searchParams = this.buildSearchParams(config.params);
    const processedData = this.processRequestData(config.data, config);

    const kyOptions: KyOptions = {
      method,
      searchParams,
      ...this.buildKyOptionsFromConfig(config),
      ...(processedData !== undefined ? { json: processedData } : {}),
    };

    try {
      const response = await this.kyInstance(endpoint, kyOptions);
      return this.processResponse<T>(response, config);
    } catch (error) {
      // ky 对 5xx 抛 HTTPError（throwHttpErrors: status >= 500）
      if (isHTTPError(error)) {
        const httpError = error;
        throw new ApiError(httpError.response.status, httpError.data);
      }
      throw error;
    }
  }

  // ─── 内部辅助 ────────────────────────────────────────────

  private buildSearchParams(params?: object): URLSearchParams | undefined {
    if (!params || Object.keys(params).length === 0) {
      return undefined;
    }

    const transformedParams = this.options.transformParams?.(params) ?? params;
    const searchParams = new URLSearchParams();

    Object.entries(transformedParams as Record<string, unknown>).forEach(([key, value]) => {
      if (value === undefined || value === null || value === '') {
        return;
      }
      if (Array.isArray(value)) {
        value.forEach((item) => searchParams.append(key, String(item)));
        return;
      }
      searchParams.set(key, String(value));
    });

    return searchParams;
  }

  private processRequestData(data: unknown, config?: ApiRequestConfig): unknown {
    if (data === undefined) {
      return undefined;
    }
    if (config?.skipTransform) {
      return data;
    }
    return config?.transformRequest?.(data) ?? this.options.transformRequest?.(data) ?? data;
  }

  private buildKyOptionsFromConfig(config?: Partial<ApiRequestConfig>): KyOptions {
    if (!config?.headers) {
      return {};
    }
    return { headers: config.headers };
  }

  private async processResponse<T>(response: Response, config: ApiRequestConfig): Promise<T> {
    // 非 2xx → 抛 ApiError（和 FetchHttpAdapter 一致）
    if (!response.ok) {
      let rawError: unknown;
      try {
        const cloned = response.clone();
        try {
          rawError = await cloned.json();
        } catch {
          rawError = await cloned.text();
        }
      } catch {
        rawError = undefined;
      }
      throw new ApiError(response.status, rawError);
    }

    if (config.responseType === 'response') return response as T;
    if (response.status === 204) return undefined as T;
    if (config.responseType === 'blob') return (await response.blob()) as T;
    if (config.responseType === 'text') return (await response.text()) as T;

    // 空 body（Content-Length: 0，如 void 返回的 PUT/DELETE）按 undefined 处理，
    // 与 FetchHttpAdapter.parseResponseBody 同口径——直接 response.json() 会抛
    // SyntaxError，把服务端已成功的写操作误判为失败
    const text = await response.text();
    if (!text.trim()) {
      return undefined as T;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      raw = text;
    }
    if (config.skipTransformResponse) return raw as T;
    return config.transformResponse?.<T>(raw) ?? this.options.transformResponse?.<T>(raw) ?? (raw as T);
  }
}
