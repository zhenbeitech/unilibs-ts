import type { TokenStorage } from './token-manager.js';

/**
 * B 端 token 存取——localStorage 存储层（家族 token-manager 同构上移）。
 *
 * 键名是产品决策（各宿主各自持有），宿主以构造参数注入；
 * storage 默认 window.localStorage、可注入替换（测试内存桩，或经 @zhenbei/unilibs-web-utils
 * safe-storage 封套防御 Safari 隐私模式/配额异常）。方法结构镜像本包 TokenStorage
 * 契约（token-manager，结构化类型），另含与 TaroTokenStorage 对齐的 setAccessToken
 * （单 opaque token 会话语义，静默登录专用）。
 */

export interface LocalTokenStorageKeys {
  accessTokenKey: string;
  refreshTokenKey: string;
}

export class LocalTokenStorage implements TokenStorage {
  private readonly keys: LocalTokenStorageKeys;
  private readonly storage: Storage;

  constructor(keys: LocalTokenStorageKeys, storage: Storage = window.localStorage) {
    this.keys = keys;
    this.storage = storage;
  }

  getAccessToken(): string | null {
    return this.storage.getItem(this.keys.accessTokenKey) || null;
  }

  getRefreshToken(): string | null {
    return this.storage.getItem(this.keys.refreshTokenKey) || null;
  }

  setTokens(accessToken: string, refreshToken: string): void {
    this.storage.setItem(this.keys.accessTokenKey, accessToken);
    this.storage.setItem(this.keys.refreshTokenKey, refreshToken);
  }

  /** 单 opaque token 会话（无 refresh 对）只写 access 键，静默登录专用 */
  setAccessToken(accessToken: string): void {
    this.storage.setItem(this.keys.accessTokenKey, accessToken);
  }

  clearTokens(): void {
    this.storage.removeItem(this.keys.accessTokenKey);
    this.storage.removeItem(this.keys.refreshTokenKey);
  }
}
