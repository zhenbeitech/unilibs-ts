import { describe, expect, it, vi } from 'vitest';

import { createTokenManager } from './token-manager.js';
import type { TokenStorage } from './token-manager.js';

function createStorage(initial: { access?: string | null; refresh?: string | null } = {}): TokenStorage & { calls: string[][] } {
  const calls: string[][] = [];
  const state = { access: initial.access ?? null, refresh: initial.refresh ?? null };
  return {
    calls,
    getAccessToken: () => state.access,
    getRefreshToken: () => state.refresh,
    setTokens: (access, refresh) => {
      calls.push([access, refresh]);
      state.access = access;
      state.refresh = refresh;
    },
    clearTokens: () => {
      state.access = null;
      state.refresh = null;
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('createTokenManager：主动单飞刷新契约', () => {
  it('刷新成功 → 写回 token 对并返回新 access；缺 refreshToken 时沿用旧值（不轮换后端）', async () => {
    const storage = createStorage({ refresh: 'rt-1' });
    const rotating = createTokenManager({ storage, refresh: async () => ({ accessToken: 'at-2', refreshToken: 'rt-2' }) });
    await expect(rotating.refreshToken?.()).resolves.toBe('at-2');
    expect(storage.calls[0]).toEqual(['at-2', 'rt-2']);

    const nonRotating = createTokenManager({
      storage: createStorage({ refresh: 'rt-1' }),
      refresh: async () => ({ accessToken: 'at-2' }),
    });
    await expect(nonRotating.refreshToken?.()).resolves.toBe('at-2');
  });

  it('并发调用共享一次 refresh（单飞），并发期发起者都用首张 refresh token', async () => {
    const storage = createStorage({ refresh: 'rt-1' });
    const gate = deferred<{ accessToken: string; refreshToken?: string } | null>();
    const refresh = vi.fn(() => gate.promise);
    const manager = createTokenManager({ storage, refresh });

    const p1 = manager.refreshToken?.();
    const p2 = manager.refreshToken?.();
    gate.resolve({ accessToken: 'at-new', refreshToken: 'rt-new' });

    await expect(p1).resolves.toBe('at-new');
    await expect(p2).resolves.toBe('at-new');
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(storage.calls).toEqual([['at-new', 'rt-new']]);
  });

  it('业务无效（null）→ 返回 null 不写 storage；网络错误 → 向上抛', async () => {
    const storage = createStorage({ refresh: 'rt-1' });
    const invalid = createTokenManager({ storage, refresh: async () => null });
    await expect(invalid.refreshToken?.()).resolves.toBeNull();
    expect(storage.calls).toEqual([]);

    const failing = createTokenManager({ storage, refresh: async () => { throw new Error('network down'); } });
    await expect(failing.refreshToken?.()).rejects.toThrow('network down');
  });

  it('无 refresh token → 直接返回 null，不发起 refresh', async () => {
    const refresh = vi.fn();
    const manager = createTokenManager({ storage: createStorage(), refresh });
    await expect(manager.refreshToken?.()).resolves.toBeNull();
    expect(refresh).not.toHaveBeenCalled();
  });
});
