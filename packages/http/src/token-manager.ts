/**
 * token 管理契约（@zhenbei/unilibs-http · auth）
 *
 * @description 家族统一的 token 存取/刷新契约与机制：TokenStorage（存取四件）、
 * TokenManager（存取 + 主动单飞刷新）。两种宿主形态都收进这份契约——
 * - adapter hooks 形态：createAuthHooks 拦 401 被动刷新
 * - 回调端口形态：宿主 client 持 TokenManager，401 时调
 *   refreshToken() 自行重试
 *
 * 单飞语义：并发的多个刷新共享一次 refresh 请求（refresh token 轮换语义下，
 * 各自为政的并发刷新会互相作废对方刚换到的 token）。
 */

/** token 存取接口（宿主实现；键名与存储介质是产品决策） */
export interface TokenStorage {
  getAccessToken: () => string | null;
  getRefreshToken: () => string | null;
  setTokens: (accessToken: string, refreshToken: string) => void;
  clearTokens: () => void;
}

/** 刷新结果：refreshToken 可选——兼容不轮换 refresh token 的后端 */
export interface RefreshTokensResult {
  accessToken: string;
  refreshToken?: string;
}

/**
 * 刷新处理器（端点路径与报文格式是后端契约，宿主私有）：业务无效返回 null，
 * 网络/服务端错误向上抛——调用方据此区分「会话过期」与「临时故障」。
 */
export type TokenRefreshHandler = (refreshToken: string) => Promise<RefreshTokensResult | null>;

export interface TokenManager extends TokenStorage {
  /**
   * 主动刷新（可选——adapter hooks 形态宿主的 manager 无此方法，照样可用）：
   * 实现应做单飞（见 createTokenManager），并发调用共享同一 in-flight promise；
   * 换到的 token 对写回 storage。业务无效返回 null；网络/服务端错误向上抛。
   */
  refreshToken?: () => Promise<string | null>;
}

export interface TokenManagerOptions {
  storage: TokenStorage;
  refresh: TokenRefreshHandler;
}

/** token 管理器工厂：storage 委托 + 单飞刷新（refreshToken 缺省时沿用旧值，兼容不轮换后端） */
export function createTokenManager(options: TokenManagerOptions): TokenManager {
  const { storage, refresh } = options;
  let refreshInFlight: Promise<string | null> | null = null;

  return {
    getAccessToken: () => storage.getAccessToken(),
    getRefreshToken: () => storage.getRefreshToken(),
    setTokens: (accessToken, refreshToken) => storage.setTokens(accessToken, refreshToken),
    clearTokens: () => storage.clearTokens(),
    refreshToken(): Promise<string | null> {
      const currentRefreshToken = storage.getRefreshToken();
      if (!currentRefreshToken) return Promise.resolve(null);
      if (!refreshInFlight) {
        refreshInFlight = (async () => {
          try {
            const next = await refresh(currentRefreshToken);
            if (!next?.accessToken) return null;
            storage.setTokens(next.accessToken, next.refreshToken ?? currentRefreshToken);
            return next.accessToken;
          } finally {
            refreshInFlight = null;
          }
        })();
      }
      return refreshInFlight;
    },
  };
}
