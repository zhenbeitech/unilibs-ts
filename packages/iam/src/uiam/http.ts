/**
 * uiam 模式 HTTP 底座与 S2S 机器令牌（对位 unilibs-go/iam/uiam 的 sdkclient 错误
 * 归一与 s2s.go）。
 *
 * - 一切请求默认携带 X-Tenant-Code 头（远端服务端读头解析租户）。
 * - 错误归一：4xx 语义码（400/401/403/404/409）保留原码，5xx 与网络故障/超时/
 *   契约破裂统一 503——上游不可用不是消费者的 4xx。
 * - fetch 可注入（测试）；运行时用全局 fetch（Node >=22）。
 */

import { newIamError } from '../api/errors.ts';
import type { NormalizedUiamConfig } from './config.ts';

/** 保留语义码的 4xx 白名单；其余 4xx 原码透出。 */
const KEEPS = new Set([400, 401, 403, 404, 409]);

const MSG_LIMIT = 300;

function clip(msg: string): string {
  return msg.length > MSG_LIMIT ? msg.slice(0, MSG_LIMIT) : msg;
}

/** 从错误响应体提取可读信息：message/msg/error 字段或原文。 */
function extractMsg(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const key of ['message', 'msg', 'error']) {
      const v = parsed[key];
      if (typeof v === 'string' && v) {
        return v;
      }
    }
    return raw;
  } catch {
    return raw;
  }
}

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

export class UiamHttp {
  readonly norm: NormalizedUiamConfig;
  private readonly fetchImpl: typeof fetch;

  constructor(norm: NormalizedUiamConfig, fetchImpl: typeof fetch = fetch) {
    this.norm = norm;
    this.fetchImpl = fetchImpl;
  }

  /** 发起请求并解析 JSON 响应；非 2xx/网络故障按模块口径归一为 IamError。 */
  async request(method: string, path: string, opts: UiamRequestOpts = {}): Promise<unknown> {
    const headers: Record<string, string> = {
      'X-Tenant-Code': this.norm.tenantCode,
      ...opts.headers,
    };
    let body: string | undefined;
    if (opts.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.json);
    } else if (opts.form !== undefined) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = opts.form.toString();
    }
    if (opts.bearer) {
      headers.Authorization = `Bearer ${opts.bearer}`;
    }
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.norm.baseUrl}${path}`, {
        method,
        headers,
        body,
        signal: AbortSignal.timeout(this.norm.timeoutMs),
      });
    } catch {
      // 网络故障/超时：上游不可用统一 503。
      throw newIamError(503, 'uiam: 服务不可用');
    }
    const raw = await res.text();
    if (!res.ok) {
      const msg = clip(extractMsg(raw));
      if (res.status >= 500) {
        throw newIamError(503, `uiam: http ${res.status}: ${msg}`);
      }
      throw newIamError(res.status, `uiam: ${msg}`);
    }
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      throw newIamError(503, 'uiam: 响应不是合法 JSON');
    }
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
    const out = (await this.http.request('POST', '/oidc/token', {
      form: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
      }),
    })) as { access_token?: string; expires_in?: number };
    if (!out.access_token) {
      throw newIamError(502, 'uiam: S2S 响应缺少 access_token');
    }
    this.cachedToken = out.access_token;
    this.expiresAtMs = Date.now() + (out.expires_in ?? 0) * 1000 - 60_000;
    return this.cachedToken;
  }
}
