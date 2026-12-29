// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { LocalTokenStorage } from './local-token-storage.js';

/**
 * LocalTokenStorage 契约：键名/storage 注入、''/缺值归一 null、单 token 写入、清空、
 * 缺省落 window.localStorage（jsdom 真实存储）——sibling 契约面对齐 taro-token-storage。
 */

/** 内存 Storage 桩（同 utils safe-storage.test 手法），测试间天然隔离 */
function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const store = new Map(Object.entries(initial));
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => [...store.keys()][index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

describe('local-token-storage', () => {
  it('缺值归一为 null（localStorage getItem 空值语义）', () => {
    const s = new LocalTokenStorage({ accessTokenKey: 'a', refreshTokenKey: 'r' }, createMemoryStorage());
    expect(s.getAccessToken()).toBeNull();
    expect(s.getRefreshToken()).toBeNull();
  });

  it('空串写入后读取同样归一 null（骨的 || null 契约）', () => {
    const s = new LocalTokenStorage(
      { accessTokenKey: 'a', refreshTokenKey: 'r' },
      createMemoryStorage({ a: '', r: '' }),
    );
    expect(s.getAccessToken()).toBeNull();
    expect(s.getRefreshToken()).toBeNull();
  });

  it('setTokens 写双键、get 双读', () => {
    const storage = createMemoryStorage();
    const s = new LocalTokenStorage({ accessTokenKey: 'app_access', refreshTokenKey: 'app_refresh' }, storage);
    s.setTokens('at-1', 'rt-1');
    expect(s.getAccessToken()).toBe('at-1');
    expect(s.getRefreshToken()).toBe('rt-1');
    expect(storage.getItem('app_access')).toBe('at-1');
    expect(storage.getItem('app_refresh')).toBe('rt-1');
  });

  it('setAccessToken 只写 access 键', () => {
    const s = new LocalTokenStorage({ accessTokenKey: 'app_access', refreshTokenKey: 'app_refresh' }, createMemoryStorage());
    s.setAccessToken('at-2');
    expect(s.getAccessToken()).toBe('at-2');
    expect(s.getRefreshToken()).toBeNull();
  });

  it('clearTokens 清双键', () => {
    const s = new LocalTokenStorage({ accessTokenKey: 'a', refreshTokenKey: 'r' }, createMemoryStorage());
    s.setTokens('at', 'rt');
    s.clearTokens();
    expect(s.getAccessToken()).toBeNull();
    expect(s.getRefreshToken()).toBeNull();
  });

  it('键名注入隔离：不同实例的键互不串', () => {
    const storage = createMemoryStorage();
    const appA = new LocalTokenStorage(
      { accessTokenKey: 'app_a_access_token', refreshTokenKey: 'app_a_refresh_token' },
      storage,
    );
    const appB = new LocalTokenStorage(
      { accessTokenKey: 'app_b_access_token', refreshTokenKey: 'app_b_refresh_token' },
      storage,
    );
    appA.setTokens('a-at', 'a-rt');
    appB.setTokens('b-at', 'b-rt');
    expect(appA.getAccessToken()).toBe('a-at');
    expect(appB.getAccessToken()).toBe('b-at');
    appB.clearTokens();
    expect(appA.getAccessToken()).toBe('a-at');
    expect(appB.getAccessToken()).toBeNull();
  });

  it('缺省 storage 落 window.localStorage（jsdom 真实存储）', () => {
    window.localStorage.removeItem('local_access');
    window.localStorage.removeItem('local_refresh');
    const s = new LocalTokenStorage({ accessTokenKey: 'local_access', refreshTokenKey: 'local_refresh' });
    s.setTokens('at', 'rt');
    expect(window.localStorage.getItem('local_access')).toBe('at');
    expect(s.getAccessToken()).toBe('at');
    s.clearTokens();
    expect(window.localStorage.getItem('local_access')).toBeNull();
    expect(window.localStorage.getItem('local_refresh')).toBeNull();
  });
});
