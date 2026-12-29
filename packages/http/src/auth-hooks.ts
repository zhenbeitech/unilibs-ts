/**
 * 鉴权钩子机器（@zhenbei/unilibs-http · auth）
 *
 * @description HttpAdapter hooks 的通用鉴权装配：beforeRequest 注入 Bearer，
 * afterResponse 对 401 做「单飞刷新 + 一次重试」。
 *
 * 宿主差异全部经端口注入（接口优先）：
 * - refresh 函数：端点路径与请求/响应报文格式是后端契约，宿主私有
 *   （如 POST /authn/refresh，snake_case 报文）
 * - onSessionExpired：过期动作（清 token + 跳登录）归宿主
 * - credentialErrorUrlIncludes：登录/选择端点的 401 是凭据错误，由页面
 *   catch 展示，不劫持刷新（否则页面刷新丢错误）
 * - refreshUrlIncludes：refresh 端点自身 401 = refresh token 失效，直接过期
 *
 * 单飞语义：并发的多个 401 共享一次 refresh 请求（refresh token 轮换语义下，
 * 各自为政的并发刷新会互相作废对方刚换到的 token）。
 */

import type { HttpAdapterHooks } from '@zhenbei/unilibs-utils';
import type { TokenManager } from './token-manager.js';

// token 契约正本在 ./token-manager（TokenStorage/TokenManager/RefreshTokensResult），
// 这里保持既有导出面（adapter hooks 形态宿主从此处 import）。
export type { RefreshTokensResult, TokenManager, TokenStorage } from './token-manager.js';
export type { TokenRefreshHandler } from './token-manager.js';

export interface AuthHooksOptions {
  tokenManager: TokenManager;
  /**
   * 用 refreshToken 换新 token 对；业务无效返回 null。
   * 端点路径、报文格式、超时策略由宿主实现（走裸 fetch，不经 adapter hooks，
   * 避免 refresh 自身 401 递归触发本逻辑）。refreshToken 可选（不轮换后端）。
   */
  refresh: (refreshToken: string) => Promise<{ accessToken: string; refreshToken?: string } | null>;
  /** 会话过期动作（清 token + 重定向登录页等） */
  onSessionExpired: () => void;
  /** 401 视为凭据错误、不触发刷新/过期的 URL 子串（登录/选择端点） */
  credentialErrorUrlIncludes?: Array<string>;
  /** refresh 端点 URL 子串（自身 401 = refresh token 失效 → 直接过期） */
  refreshUrlIncludes?: string;
}

export function createAuthHooks(options: AuthHooksOptions): HttpAdapterHooks {
  const { tokenManager, refresh, onSessionExpired } = options;
  const credentialErrorUrlIncludes = options.credentialErrorUrlIncludes ?? [];
  const refreshUrlIncludes = options.refreshUrlIncludes ?? '';

  let refreshInFlight: Promise<string | null> | null = null;

  async function refreshAccessToken(): Promise<string | null> {
    const refreshToken = tokenManager.getRefreshToken();
    if (!refreshToken) return null;
    if (!refreshInFlight) {
      refreshInFlight = (async () => {
        try {
          const tokens = await refresh(refreshToken);
          if (!tokens?.accessToken) return null;
          tokenManager.setTokens(tokens.accessToken, tokens.refreshToken ?? refreshToken);
          return tokens.accessToken;
        } catch {
          return null;
        } finally {
          refreshInFlight = null;
        }
      })();
    }
    return refreshInFlight;
  }

  return {
    beforeRequest: (ctx) => {
      const token = tokenManager.getAccessToken();
      if (token) ctx.headers['Authorization'] = `Bearer ${token}`;
      return ctx;
    },
    afterResponse: async (ctx) => {
      if (ctx.status !== 401) return ctx;
      const url = ctx.url ?? '';
      // 登录/选择端点：401 = 凭据或 selectionToken 错误，由页面 catch 展示
      if (credentialErrorUrlIncludes.some((fragment) => url.includes(fragment))) {
        return ctx;
      }
      // refresh 端点自身 401：refresh token 已失效，直接重登
      if (refreshUrlIncludes && url.includes(refreshUrlIncludes)) {
        onSessionExpired();
        return ctx;
      }
      // 业务 API 401：单飞刷新一次并带新 token 重试（adapter 消费 _retryWithToken）
      const newToken = await refreshAccessToken();
      if (newToken) {
        return { ...ctx, _retryWithToken: newToken };
      }
      onSessionExpired();
      return ctx;
    },
  };
}
