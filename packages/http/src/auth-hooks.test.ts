import { describe, expect, it, vi } from 'vitest';

import { createAuthHooks } from './auth-hooks.js';
import type { TokenManager } from './auth-hooks.js';
import type { ResponseHookContext } from '@zhenbei/unilibs-utils';

function createContext(partial: Partial<ResponseHookContext> = {}): ResponseHookContext {
  return {
    status: 401,
    headers: {},
    data: undefined,
    url: 'https://api.example.com/api/v1/things',
    ...partial,
  };
}

function createTokenManager(tokens: { access?: string | null; refresh?: string | null } = {}): TokenManager {
  return {
    getAccessToken: () => tokens.access ?? null,
    getRefreshToken: () => tokens.refresh ?? null,
    setTokens: vi.fn(),
    clearTokens: vi.fn(),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('createAuthHooks：401 单飞刷新', () => {
  it('业务 401 → 刷新成功 → 返回 _retryWithToken 并写回 token 对', async () => {
    const tokenManager = createTokenManager({ access: 'stale', refresh: 'rt-1' });
    const hooks = createAuthHooks({
      tokenManager,
      refresh: async () => ({ accessToken: 'at-2', refreshToken: 'rt-2' }),
      onSessionExpired: vi.fn(),
    });

    const result = await hooks.afterResponse!(createContext());

    expect(tokenManager.setTokens).toHaveBeenCalledWith('at-2', 'rt-2');
    expect((result as { _retryWithToken?: string })._retryWithToken).toBe('at-2');
  });

  it('并发两个 401 只发起一次 refresh（单飞共享）', async () => {
    const tokenManager = createTokenManager({ refresh: 'rt-1' });
    const gate = deferred<{ accessToken: string; refreshToken: string } | null>();
    const refresh = vi.fn(() => gate.promise);
    const hooks = createAuthHooks({ tokenManager, refresh, onSessionExpired: vi.fn() });

    // 两个 401 先挂起在同一个 refreshInFlight 上，再放闸
    const p1 = hooks.afterResponse!(createContext());
    const p2 = hooks.afterResponse!(createContext({ url: 'https://api.example.com/api/v1/others' }));
    gate.resolve({ accessToken: 'at-new', refreshToken: 'rt-new' });
    const [a, b] = await Promise.all([p1, p2]);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect((a as { _retryWithToken?: string })._retryWithToken).toBe('at-new');
    expect((b as { _retryWithToken?: string })._retryWithToken).toBe('at-new');
  });

  it('刷新失败 → onSessionExpired，无重试 token', async () => {
    const tokenManager = createTokenManager({ refresh: 'rt-1' });
    const expire = vi.fn();
    const hooks = createAuthHooks({
      tokenManager,
      refresh: async () => null,
      onSessionExpired: expire,
    });

    const result = await hooks.afterResponse!(createContext());

    expect(expire).toHaveBeenCalledTimes(1);
    expect((result as { _retryWithToken?: string })._retryWithToken).toBeUndefined();
  });

  it('无 refresh token → 直接过期，不调 refresh', async () => {
    const tokenManager = createTokenManager({ access: 'stale' });
    const refresh = vi.fn();
    const expire = vi.fn();
    const hooks = createAuthHooks({ tokenManager, refresh, onSessionExpired: expire });

    await hooks.afterResponse!(createContext());

    expect(refresh).not.toHaveBeenCalled();
    expect(expire).toHaveBeenCalledTimes(1);
  });

  it('凭据端点（登录/选择）401 不劫持：不刷新、不过期', async () => {
    const tokenManager = createTokenManager({ refresh: 'rt-1' });
    const refresh = vi.fn();
    const expire = vi.fn();
    const hooks = createAuthHooks({
      tokenManager,
      refresh,
      onSessionExpired: expire,
      credentialErrorUrlIncludes: ['/authn/login', '/authn/select'],
    });

    const result = await hooks.afterResponse!(createContext({ url: 'https://api.example.com/api/v1/enterprise/authn/login' }));

    expect(refresh).not.toHaveBeenCalled();
    expect(expire).not.toHaveBeenCalled();
    expect((result as { _retryWithToken?: string })._retryWithToken).toBeUndefined();
  });

  it('refresh 端点自身 401 → 直接过期', async () => {
    const tokenManager = createTokenManager({ refresh: 'rt-1' });
    const refresh = vi.fn();
    const expire = vi.fn();
    const hooks = createAuthHooks({
      tokenManager,
      refresh,
      onSessionExpired: expire,
      refreshUrlIncludes: '/authn/refresh',
    });

    await hooks.afterResponse!(createContext({ url: 'https://api.example.com/api/v1/enterprise/authn/refresh' }));

    expect(refresh).not.toHaveBeenCalled();
    expect(expire).toHaveBeenCalledTimes(1);
  });

  it('beforeRequest 注入 Bearer；refresh 抛错按失败处理', async () => {
    const tokenManager = createTokenManager({ access: 'at-1' });
    const hooks = createAuthHooks({
      tokenManager,
      refresh: async () => {
        throw new Error('network down');
      },
      onSessionExpired: vi.fn(),
    });

    const beforeCtx = { url: 'u', method: 'GET', headers: {} as Record<string, string> };
    hooks.beforeRequest?.(beforeCtx);
    expect(beforeCtx.headers['Authorization']).toBe('Bearer at-1');

    const result = await hooks.afterResponse!(createContext());
    expect((result as { _retryWithToken?: string })._retryWithToken).toBeUndefined();
  });
});
