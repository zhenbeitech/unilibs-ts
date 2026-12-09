/**
 * 工厂门面测试（对位 Go 侧 iam_test.go 的工厂矩阵）：
 * 默认形态、模式分派、deps 注入、非法配置在工厂期即失败。
 */

import { describe, expect, it } from 'vitest';

import {
  IamError,
  IamPendingError,
  PermissionRegistry,
  PENDING_TENANT_SELECTION,
  isIamPendingError,
  newIamError,
} from './api/index.ts';
import type { TenantContext } from './local/tenant.ts';
import { createIam } from './facade.ts';
import { LocalIamEngine } from './local/engine.ts';
import { MemoryIdentityStore, MemorySessionStore } from './local/memory-stores.ts';
import { UiamIamService } from './uiam/service.ts';

async function expectIam(p: Promise<unknown> | (() => unknown), code: number): Promise<void> {
  const thunk = typeof p === 'function' ? Promise.resolve().then(p) : p;
  await thunk.then(
    () => {
      throw new Error(`expected IamError ${code}, got success`);
    },
    (err: unknown) => {
      expect(err).toBeInstanceOf(IamError);
      expect((err as IamError).code).toBe(code);
    },
  );
}

describe('createIam 工厂', () => {
  it('零参默认：local 引擎 + 内存存储，全链路开箱可用', async () => {
    const iam = createIam();
    expect(iam).toBeInstanceOf(LocalIamEngine);
    expect((iam as LocalIamEngine).tokenMode()).toBe('opaque');
    await iam.register({ identifier: 'alice', password: 'secret12' });
    const sess = await iam.login({ identifier: 'alice', password: 'secret12' });
    const p = await iam.verify(sess.token);
    expect(p.identifier).toBe('alice');
    await iam.logout(sess.token);
    await expectIam(iam.verify(sess.token), 401);
  });

  it('空串 mode 按 local；显式 local 同', () => {
    expect(createIam({ mode: '' })).toBeInstanceOf(LocalIamEngine);
    expect(createIam({ mode: 'local' })).toBeInstanceOf(LocalIamEngine);
  });

  it('jwt 模式：签发 HS256 JWT；缺 secret 在工厂期即抛 500', async () => {
    const iam = createIam({ local: { tokenMode: 'jwt', jwtSecret: 'k' } });
    expect((iam as LocalIamEngine).tokenMode()).toBe('jwt');
    await iam.register({ identifier: 'alice', password: 'secret12' });
    const sess = await iam.login({ identifier: 'alice', password: 'secret12' });
    expect(sess.token.split('.')).toHaveLength(3);
    await expectIam(() => createIam({ local: { tokenMode: 'jwt' } }), 500);
  });

  it('sessionEnricher 经工厂透传（0.4.6）：登录冻结宿主上下文进会话', async () => {
    const iam = createIam(
      { local: { bcryptCost: 4 } },
      { sessionEnricher: (principal) => ({ ...principal, tenantCode: 'acme' }) },
    );
    await iam.register({ identifier: 'alice', password: 'secret12' });
    const sess = await iam.login({ identifier: 'alice', password: 'secret12' });
    expect(sess.principal.tenantCode).toBe('acme');
    expect((await iam.verify(sess.token)).tenantCode).toBe('acme');
  });

  it('mfa 经工厂透传（0.5.1）：enrolled 身份登录进 MFA 门', async () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    const iam = createIam(
      { local: { bcryptCost: 4 } },
      {
        mfa: {
          isEnrolled: async () => true,
          getTotpSecret: async () => secret,
          issueMfaTicket: async () => 'tk-1',
          consumeMfaTicket: async () => null,
        },
      },
    );
    await iam.register({ identifier: 'bob', password: 'secret12' });
    let pending = false;
    try {
      await iam.login({ identifier: 'bob', password: 'secret12' });
    } catch (e) {
      pending = (e as { kind?: string }).kind === 'mfa_required';
    }
    expect(pending).toBe(true);
  });

  it('tenantSelectionStore 经工厂透传（0.6.0）：多租户登录进租户 pending 门，selectTenant 免密选定', async () => {
    const memberships = new Map<string, TenantContext[]>();
    const iam = createIam(
      { local: { bcryptCost: 4 } },
      {
        tenantSelectionStore: {
          listTenantCodesFor: async (identityId) => memberships.get(identityId) ?? [],
          resolveMembershipContext: async (identityId, tenantCode) => {
            const hit = (memberships.get(identityId) ?? []).find((t) => t.tenantCode === tenantCode);
            if (!hit) throw newIamError(404, 'membership not found');
            return hit;
          },
        },
      },
    );
    const identity = await iam.register({ identifier: 'alice', password: 'secret12' });
    memberships.set(identity.id, [
      { tenantCode: 'acme', tenantName: 'Acme Inc' },
      { tenantCode: 'beta', tenantName: 'Beta LLC' },
    ]);
    let err: unknown;
    try {
      await iam.login({ identifier: 'alice', password: 'secret12' });
    } catch (e) {
      err = e;
    }
    expect(isIamPendingError(err)).toBe(true);
    expect((err as IamPendingError).kind).toBe(PENDING_TENANT_SELECTION);
    // 未显式传 pendingStore：引擎内置缺省 MemoryPendingTokenStore 承接 selectionToken
    const session = await iam.selectTenant({
      identifier: '',
      password: '',
      tenantCode: 'beta',
      selectionToken: (err as IamPendingError).selectionToken,
    });
    expect(session.principal.tenantCode).toBe('beta');
    expect((await iam.verify(session.token)).tenantCode).toBe('beta');
  });

  it('uiam 模式：装配 UiamIamService；配置非法工厂期 500；未知模式 500', async () => {
    await expectIam(() => createIam({ mode: 'uiam' }), 500); // 缺 uiam.baseUrl
    await expectIam(() => createIam({ mode: 'uiam', uiam: { baseUrl: '' } }), 500);
    const iam = createIam({
      mode: 'uiam',
      uiam: { baseUrl: 'http://u:8081', insecureSkipTenantCheck: true },
    });
    expect(iam).toBeInstanceOf(UiamIamService);
    await expectIam(iam.exchangeSession('x'), 501); // uiam 模式自身的契约 501 面
    await expectIam(() => createIam({ mode: 'ldap' }), 500);
  });

  it('deps 注入尊重自备存储与注册表；now 时钟注入生效', async () => {
    let now = new Date('2026-10-06T10:00:00Z');
    const identities = new MemoryIdentityStore(() => now);
    const sessions = new MemorySessionStore(() => now);
    const registry = new PermissionRegistry();
    registry.registerRole('editor', ['doc:write']);
    const iam = createIam(
      { local: { bcryptCost: 4, tokenTtlMs: 3600_000 } },
      { identityStore: identities, sessionStore: sessions, registry, now: () => now },
    );
    const identity = await iam.register({ identifier: 'alice', password: 'secret12' });
    await iam.assignRoles(identity.id, ['editor']);
    const sess = await iam.login({ identifier: 'alice', password: 'secret12' });
    expect(sess.expiresAt).toBe('2026-10-06T11:00:00.000Z');
    const p = await iam.verify(sess.token);
    expect(p.permissionCodes).toEqual(['doc:write']);
    now = new Date(now.getTime() + 3600_000 + 1);
    await expectIam(iam.verify(sess.token), 401);
    // 共享存储：同一 identities 可被另一个引擎实例读取。
    const reader = createIam({ local: { bcryptCost: 4 } }, { identityStore: identities });
    expect(await reader.count()).toBe(1);
  });
});
