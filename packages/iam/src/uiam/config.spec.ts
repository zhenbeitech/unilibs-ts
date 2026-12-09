import { describe, expect, it } from 'vitest';

import { IamError } from '../api/errors.ts';
import {
  DEFAULT_PERMISSIONS_CACHE_TTL_MS,
  DEFAULT_TIMEOUT_MS,
  normalizeUiamConfig,
} from './config.ts';

/** 同步抛出的 500 断言（对位 facade.spec 的 expectIam thunk 版）。 */
function expectIamThrow(thunk: () => unknown, code: number): void {
  let err: unknown;
  try {
    thunk();
  } catch (e) {
    err = e;
  }
  expect(err).toBeInstanceOf(IamError);
  expect((err as IamError).code).toBe(code);
}

describe('normalizeUiamConfig', () => {
  it('缺 baseUrl 抛 500', () => {
    expectIamThrow(() => normalizeUiamConfig({ tenantCode: 't1' }), 500);
  });

  it('缺 tenantCode 抛 500（静默关闭归属校验正是要堵的洞）', () => {
    expectIamThrow(() => normalizeUiamConfig({ baseUrl: 'http://u:8081' }), 500);
  });

  it('insecureSkipTenantCheck=true 是留空 tenantCode 的显式逃生门', () => {
    const norm = normalizeUiamConfig({ baseUrl: 'http://u:8081', insecureSkipTenantCheck: true });
    expect(norm.tenantCode).toBe('');
    expect(norm.insecureSkipTenantCheck).toBe(true);
  });

  it('jwksAppId 缺省回落 clientId', () => {
    const norm = normalizeUiamConfig({
      baseUrl: 'http://u:8081',
      tenantCode: 't1',
      clientId: 'app-1',
    });
    expect(norm.jwksAppId).toBe('app-1');
    expect(norm.jwksUrl).toBe('http://u:8081/oauth2/jwks.json?appId=app-1');
  });

  it('显式 jwksUrl 原样保留，不拼接', () => {
    const norm = normalizeUiamConfig({
      baseUrl: 'http://u:8081',
      tenantCode: 't1',
      jwksUrl: 'http://other:9/jwks',
    });
    expect(norm.jwksUrl).toBe('http://other:9/jwks');
  });

  it('权限缓存与超时补默认值', () => {
    const norm = normalizeUiamConfig({ baseUrl: 'http://u:8081', tenantCode: 't1' });
    expect(norm.permissionsCacheTtlMs).toBe(DEFAULT_PERMISSIONS_CACHE_TTL_MS);
    expect(norm.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
  });

  it('显式 TTL/超时原样保留', () => {
    const norm = normalizeUiamConfig({
      baseUrl: 'http://u:8081',
      tenantCode: 't1',
      permissionsCacheTtlMs: 1_000,
      timeoutMs: 2_000,
    });
    expect(norm.permissionsCacheTtlMs).toBe(1_000);
    expect(norm.timeoutMs).toBe(2_000);
  });
});
