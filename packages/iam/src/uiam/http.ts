import { newIamError } from '../api/errors.ts';
import type { NormalizedUiamConfig } from './config.ts';

export interface UiamRequestOpts {
  /** JSON 载荷（自动 application/json）。 */
  json?: unknown;
  /** 表单载荷（自动 application/x-www-form-urlencoded）。 */
  form?: URLSearchParams;
  /** Bearer 令牌（认证面用户令牌 / 管理面 S2S 机器令牌）。 */
  bearer?: string;
  /** 附加请求头（如 X-Execution-Mandate / X-Biz-Ref / DPoP / x-uiam-resource）。 */
  headers?: Record<string, string>;
}

/**
 * Remote identity adapter. Each operation gets its own SDK token store.
 * Only the machine credential cache is shared across requests.
 */
export class UiamHttp {
  readonly norm: NormalizedUiamConfig;
  private readonly fetchImpl: typeof fetch;

  constructor(norm: NormalizedUiamConfig, fetchImpl: typeof fetch = fetch) {
    this.norm = norm;
    this.fetchImpl = fetchImpl;
  }

  /** @internal Only the implementation depends on the optional SDK's types. */
  async call<T>(run: (sdk: import('@uiam/uiam-sdk-js').UiamClient) => Promise<T>, bearer?: string): Promise<T> {
    const sdk = await import('@uiam/uiam-sdk-js').catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === 'ERR_MODULE_NOT_FOUND') {
        throw newIamError(500, 'Remote identity requires @uiam/uiam-sdk-js');
      }
      throw error;
    });
    const client = sdk.createClient({
      baseUrl: this.norm.baseUrl,
      defaultHeaders: { 'X-Tenant-Code': this.norm.tenantCode },
      httpAdapter: new sdk.FetchHttpAdapter({ fetchImpl: this.fetchImpl, timeoutMs: this.norm.timeoutMs }),
    });
    if (bearer) client.tokens().set(bearer, '');
    try {
      return await run(client);
    } catch (error) {
      if (error instanceof sdk.APIError && error.httpStatus >= 400 && error.httpStatus < 500) {
        throw newIamError(error.httpStatus, 'uiam: ' + error.msg.slice(0, 300));
      }
      throw newIamError(503, 'uiam: remote service unavailable or invalid response');
    }
  }

  /** SDK transport for extensions without a matching typed operation. */
  async request(method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'HEAD' | 'OPTIONS', path: string, opts: UiamRequestOpts = {}): Promise<unknown> {
    return this.call(
      (client) =>
        opts.form
          ? client.doForm(path, Object.fromEntries(opts.form), '', '', undefined, opts.headers ?? null)
          : client.doWithHeaders(method, path, null, opts.headers ?? null, opts.json, !!opts.bearer),
      opts.bearer,
    );
  }
}

/**
 * S2S 管理 client_credentials 服务令牌（POST /oidc/token），缓存至到期前 60 秒。
 * 未配置 clientId/clientSecret 时恒 501（管理面能力未装配，不静默降级）。
 */
export class S2STokenManager {
  private readonly http: UiamHttp;
  private cachedToken = '';
  private expiresAtMs = 0;

  constructor(http: UiamHttp) {
    this.http = http;
  }

  async token(): Promise<string> {
    const { clientId, clientSecret } = this.http.norm;
    if (!clientId || !clientSecret) {
      throw newIamError(501, 'uiam: 未配置 S2S 凭证（clientId/clientSecret），管理面能力不可用');
    }
    if (this.cachedToken && Date.now() < this.expiresAtMs) {
      return this.cachedToken;
    }
    const out = await this.http.call((client) =>
      client.authentication.oidc.clientCredentials({
        client_id: clientId,
        client_secret: clientSecret,
      }),
    );
    if (!out?.access_token) {
      throw newIamError(502, 'uiam: S2S 响应缺少 access_token');
    }
    this.cachedToken = out.access_token;
    this.expiresAtMs = Date.now() + (out.expires_in ?? 0) * 1000 - 60_000;
    return this.cachedToken;
  }
}
