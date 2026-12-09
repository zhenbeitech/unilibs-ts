/**
 * 契约层测试：错误体系 / 权限注册表 / tier 守卫原语 / 配置归一 / 存储错误归一。
 * 对位 Go 侧 api 包与 local/config 的行为锁定。
 */

import { describe, expect, it } from 'vitest';

import {
  ERR_BAD_REQUEST,
  ERR_CONFLICT,
  ERR_FORBIDDEN,
  ERR_INTERNAL,
  ERR_NOT_FOUND,
  ERR_NOT_IMPLEMENTED,
  ERR_SERVICE_UNAVAILABLE,
  ERR_TOO_MANY_REQUESTS,
  ERR_UNAUTHORIZED,
  IamError,
  IamPendingError,
  PENDING_MFA,
  PENDING_TENANT_SELECTION,
  STATUS_NORMAL,
  TIER_ENTERPRISE,
  TIER_PLATFORM,
  TIER_USER,
  newIamError,
  requireTier,
  statusCodeOf,
  tierMatchesPath,
  tierUrlPrefix,
} from './api/index.ts';
import { PermissionRegistry } from './api/index.ts';
import { ROLE_SUPER_ADMIN } from './api/index.ts';
import {
  DEFAULT_BCRYPT_COST,
  DEFAULT_LOGIN_FAIL_WINDOW_MS,
  DEFAULT_LOGIN_MAX_FAILURES,
  DEFAULT_PASSWORD_MIN,
  DEFAULT_TOKEN_TTL_MS,
  TOKEN_MODE_JWT,
  TOKEN_MODE_OPAQUE,
  normalizeLocalIamConfig,
} from './local/config.ts';
import { normalizeStoreErr } from './local/stores.ts';

describe('错误体系（api/errors）', () => {
  it('哨兵错误携带 HTTP 语义码与诊断文本', () => {
    expect(ERR_BAD_REQUEST.code).toBe(400);
    expect(ERR_UNAUTHORIZED.code).toBe(401);
    expect(ERR_FORBIDDEN.code).toBe(403);
    expect(ERR_NOT_FOUND.code).toBe(404);
    expect(ERR_CONFLICT.code).toBe(409);
    expect(ERR_TOO_MANY_REQUESTS.code).toBe(429);
    expect(ERR_INTERNAL.code).toBe(500);
    expect(ERR_NOT_IMPLEMENTED.code).toBe(501);
    expect(ERR_SERVICE_UNAVAILABLE.code).toBe(503);
    expect(ERR_UNAUTHORIZED.msg).toBe('unauthorized');
  });

  it('错误文本形态 iam: <code> <msg>（与 Go 侧 Error() 一致）', () => {
    expect(new IamError(401, 'unauthorized').message).toBe('iam: 401 unauthorized');
    expect(newIamError(418, "i'm a teapot").message).toBe("iam: 418 i'm a teapot");
  });

  it('statusCodeOf：IamError/IamPendingError 取 code，其余一律 500', () => {
    expect(statusCodeOf(ERR_FORBIDDEN)).toBe(403);
    expect(statusCodeOf(new IamPendingError({ code: 409, kind: PENDING_TENANT_SELECTION }))).toBe(409);
    expect(statusCodeOf(new Error('boom'))).toBe(500);
    expect(statusCodeOf(undefined)).toBe(500);
    expect(statusCodeOf('not an error')).toBe(500);
  });

  it('PendingError 携带中间门凭证（mfa/租户选择），非最终失败', () => {
    const mfa = new IamPendingError({ code: 401, kind: PENDING_MFA, mfaToken: 'm-1' });
    expect(mfa.kind).toBe(PENDING_MFA);
    expect(mfa.mfaToken).toBe('m-1');
    expect(mfa.selectionToken).toBe('');
    const tenant = new IamPendingError({
      code: 409,
      kind: PENDING_TENANT_SELECTION,
      selectionToken: 's-1',
      availableTenants: [{ id: 't1', code: 'acme', name: 'Acme', logo: '' }],
    });
    expect(tenant.availableTenants).toHaveLength(1);
    expect(tenant.availableTenants[0].code).toBe('acme');
  });
});

describe('权限注册表（api/registry）', () => {
  it('角色集展开为去重排序的权限码并集', () => {
    const r = new PermissionRegistry();
    r.registerRole('editor', ['doc:write', 'doc:read']);
    r.registerRole('viewer', ['doc:read']);
    expect(r.codesOf(['viewer', 'editor'])).toEqual(['doc:read', 'doc:write']);
  });

  it('空码被剔除；未知角色展开为空', () => {
    const r = new PermissionRegistry();
    r.registerRole('odd', ['', 'a:b']);
    expect(r.codesOf(['odd'])).toEqual(['a:b']);
    expect(r.codesOf(['ghost'])).toEqual([]);
    expect(r.codesOf([])).toEqual([]);
  });

  it('super_admin 免注册，直取全部已注册码并集', () => {
    const r = new PermissionRegistry();
    r.registerRole('editor', ['doc:write']);
    r.registerRole('billing', ['fee:read']);
    expect(r.codesOf([ROLE_SUPER_ADMIN])).toEqual(['doc:write', 'fee:read']);
    expect(r.codesOf([ROLE_SUPER_ADMIN, 'editor'])).toEqual(['doc:write', 'fee:read']);
  });

  it('重复注册覆盖旧码集', () => {
    const r = new PermissionRegistry();
    r.registerRole('editor', ['doc:write']);
    r.registerRole('editor', ['doc:read']);
    expect(r.codesOf(['editor'])).toEqual(['doc:read']);
  });
});

describe('tier 守卫原语（api/tier）', () => {
  const principalOf = (tier: string) => ({
    id: 'id-1',
    identifier: 'u1',
    displayName: '',
    email: '',
    phone: '',
    avatar: '',
    status: STATUS_NORMAL,
    sessionId: 's-1',
    permissionCodes: [],
    tier,
    tenantCode: '',
    dataScope: '',
    principalType: '',
  });

  it('requireTier：无主体 / 空 id → 401；tier 不符 → 403', () => {
    expect(() => requireTier(null, TIER_USER)).toThrowError(IamError);
    expect(() => requireTier(undefined, TIER_USER)).toThrowError(
      expect.objectContaining({ code: 401 }) as Error,
    );
    expect(() => requireTier({ ...principalOf(''), id: '' }, TIER_USER)).toThrowError(
      expect.objectContaining({ code: 401 }) as Error,
    );
    expect(() => requireTier(principalOf(TIER_PLATFORM), TIER_USER)).toThrowError(
      expect.objectContaining({ code: 403 }) as Error,
    );
    expect(() => requireTier(principalOf(TIER_USER), TIER_USER)).not.toThrow();
  });

  it('严格相等：空 tier 不匹配任何层级（含 user）——fail-closed', () => {
    expect(() => requireTier(principalOf(''), TIER_USER)).toThrowError(
      expect.objectContaining({ code: 403 }) as Error,
    );
  });

  it('tierUrlPrefix 与常量前缀成对', () => {
    expect(tierUrlPrefix(TIER_PLATFORM)).toBe('/platform');
    expect(tierUrlPrefix(TIER_ENTERPRISE)).toBe('/enterprise');
    expect(tierUrlPrefix('workspace')).toBe('/workspace');
    expect(tierUrlPrefix(TIER_USER)).toBe('/user');
    expect(tierUrlPrefix('')).toBe('');
    expect(tierUrlPrefix('bogus')).toBe('');
  });

  it('matchPath 段精确匹配：/user 不放行 /users', () => {
    expect(tierMatchesPath(TIER_USER, '/user')).toBe(true);
    expect(tierMatchesPath(TIER_USER, '/user/42')).toBe(true);
    expect(tierMatchesPath(TIER_USER, '/users')).toBe(false);
    expect(tierMatchesPath(TIER_USER, '/userx')).toBe(false);
    expect(tierMatchesPath(TIER_USER, '/enterprise/user')).toBe(false);
    expect(tierMatchesPath(TIER_ENTERPRISE, '/enterprise/api/v1/x')).toBe(true);
    expect(tierMatchesPath('', '/user')).toBe(false);
  });
});

describe('local 配置归一（local/config）', () => {
  it('空配置落默认值（opaque / 7 天 / cost 10 / 最小 6 / 5 次 × 15 分钟）', () => {
    const c = normalizeLocalIamConfig({});
    expect(c.tokenMode).toBe(TOKEN_MODE_OPAQUE);
    expect(c.tokenTtlMs).toBe(DEFAULT_TOKEN_TTL_MS);
    expect(c.bcryptCost).toBe(DEFAULT_BCRYPT_COST);
    expect(c.passwordMinLen).toBe(DEFAULT_PASSWORD_MIN);
    expect(c.loginMaxFailures).toBe(DEFAULT_LOGIN_MAX_FAILURES);
    expect(c.loginFailWindowMs).toBe(DEFAULT_LOGIN_FAIL_WINDOW_MS);
    expect(c.tokenSliding).toBe(false);
  });

  it('显式值透传；0 值回落默认；负 loginMaxFailures 原样保留（显式关闭）', () => {
    const c = normalizeLocalIamConfig({
      tokenMode: TOKEN_MODE_JWT,
      jwtSecret: 's',
      tokenTtlMs: 3600_000,
      bcryptCost: 4,
      passwordMinLen: 8,
      loginMaxFailures: -1,
    });
    expect(c.tokenTtlMs).toBe(3600_000);
    expect(c.bcryptCost).toBe(4);
    expect(c.passwordMinLen).toBe(8);
    expect(c.loginMaxFailures).toBe(-1);
    const zeroed = normalizeLocalIamConfig({ tokenTtlMs: 0, bcryptCost: 0, passwordMinLen: 0 });
    expect(zeroed.tokenTtlMs).toBe(DEFAULT_TOKEN_TTL_MS);
    expect(zeroed.bcryptCost).toBe(DEFAULT_BCRYPT_COST);
    expect(zeroed.passwordMinLen).toBe(DEFAULT_PASSWORD_MIN);
  });

  it('非法配置抛 500：未知模式 / jwt 缺 secret / cost 越界', () => {
    expect(() => normalizeLocalIamConfig({ tokenMode: 'magic' })).toThrowError(
      expect.objectContaining({ code: 500 }) as Error,
    );
    expect(() => normalizeLocalIamConfig({ tokenMode: TOKEN_MODE_JWT })).toThrowError(
      expect.objectContaining({ code: 500 }) as Error,
    );
    expect(() => normalizeLocalIamConfig({ bcryptCost: 3 })).toThrowError(
      expect.objectContaining({ code: 500 }) as Error,
    );
    expect(() => normalizeLocalIamConfig({ bcryptCost: 99 })).toThrowError(
      expect.objectContaining({ code: 500 }) as Error,
    );
    expect(() => normalizeLocalIamConfig({ tokenMode: TOKEN_MODE_JWT, jwtSecret: 'ok' })).not.toThrow();
  });
});

describe('存储错误归一（local/stores.normalizeStoreErr）', () => {
  it('Prisma 方言码收敛：P2002 → 409，P2025 → 404', () => {
    expect(normalizeStoreErr(Object.assign(new Error('dup'), { code: 'P2002' }))).toBe(ERR_CONFLICT);
    expect(normalizeStoreErr(Object.assign(new Error('missing'), { code: 'P2025' }))).toBe(ERR_NOT_FOUND);
  });

  it('SQL 方言文案兜底收敛为 409；其余错误原样透传', () => {
    expect(normalizeStoreErr(new Error('UNIQUE constraint failed: iam_identities.identifier'))).toBe(
      ERR_CONFLICT,
    );
    expect(normalizeStoreErr(new Error('duplicate key value violates unique constraint'))).toBe(
      ERR_CONFLICT,
    );
    expect(normalizeStoreErr(new Error('Error 1062: Duplicate entry'))).toBe(ERR_CONFLICT);
    const other = new Error('connection refused');
    expect(normalizeStoreErr(other)).toBe(other);
    expect(normalizeStoreErr(null)).toBe(null);
  });
});
