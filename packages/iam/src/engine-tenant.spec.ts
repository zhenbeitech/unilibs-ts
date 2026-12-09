/**
 * LocalIamEngine 租户选择能力面测试（0.6.0，计划 Task A1 Step 1 清单）：
 * login 租户门（0/1/n）、selectTenant 免密（selectionToken 一次性）/重认证
 * 双路径、未装配恒 501、verifyMfa 完成后同口径进租户门、TTL 过期。
 */

import { describe, expect, it } from 'vitest';

import {
  IamPendingError,
  PENDING_MFA,
  PENDING_TENANT_SELECTION,
  isIamError,
  isIamPendingError,
  newIamError,
} from './api/index.ts';
import type { Principal } from './api/types.ts';
import { MemoryIdentityStore, MemorySessionStore } from './local/memory-stores.ts';
import { LocalIamEngine } from './local/engine.ts';
import { MemoryPendingTokenStore } from './local/pending-token.ts';
import type { TenantContext, TenantSelectionStore } from './local/tenant.ts';
import { SELECTION_TOKEN_TTL_MS } from './local/tenant.ts';
import { OpaqueIssuer } from './local/token.ts';
import { generateTotp } from './local/totp.ts';

/** RFC 6238 测试 secret（与 engine-mfa.spec.ts 同源，'12345678901234567890'）。 */
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

/** 测试用租户归属目录：可按 identityId 设置候选租户；未命中抛同码 IamError（自备存储形态）。 */
function makeSelectionStore(): TenantSelectionStore & {
  setMemberships(identityId: string, tenants: TenantContext[]): void;
} {
  const memberships = new Map<string, TenantContext[]>();
  return {
    setMemberships: (identityId, tenants) => memberships.set(identityId, tenants),
    listTenantCodesFor: async (identityId) => memberships.get(identityId) ?? [],
    resolveMembershipContext: async (identityId, tenantCode) => {
      const hit = (memberships.get(identityId) ?? []).find((t) => t.tenantCode === tenantCode);
      if (!hit) {
        throw newIamError(404, `membership ${tenantCode} not found`);
      }
      return hit;
    },
  };
}

function newEngine(
  tenantSelectionStore?: TenantSelectionStore,
  opts: {
    sessionEnricher?: (principal: Principal) => Principal;
    now?: () => Date;
  } = {},
) {
  const now = opts.now ?? (() => new Date());
  const identities = new MemoryIdentityStore(now);
  const engine = new LocalIamEngine(
    { bcryptCost: 4 },
    {
      identities,
      issuer: new OpaqueIssuer(new MemorySessionStore(now), 3600_000),
      ...(tenantSelectionStore ? { tenantSelectionStore, pendingStore: new MemoryPendingTokenStore(now) } : {}),
      ...(opts.sessionEnricher ? { sessionEnricher: opts.sessionEnricher } : {}),
      now,
    },
  );
  return { engine };
}

/** MFA enrolled 身份（复用 engine-mfa.spec.ts 的内存票据形态）。 */
function makeMfaStore() {
  const enrolled = new Set<string>();
  const tickets = new Map<string, string>();
  return {
    enroll: (identityId: string) => enrolled.add(identityId),
    isEnrolled: async (identityId: string) => enrolled.has(identityId),
    getTotpSecret: async () => RFC_SECRET,
    issueMfaTicket: async (identityId: string) => {
      const token = `mfa-ticket-${identityId}`;
      tickets.set(token, identityId);
      return token;
    },
    consumeMfaTicket: async (mfaToken: string) => tickets.get(mfaToken) ?? null,
  };
}

async function loginPendingToken(engine: LocalIamEngine, identifier: string): Promise<IamPendingError> {
  try {
    await engine.login({ identifier, password: 'secret12' });
  } catch (e) {
    if (isIamPendingError(e)) return e;
    throw e;
  }
  throw new Error('expected login to be intercepted by a pending gate');
}

describe('LocalIamEngine 租户门（login，0.6.0）', () => {
  it('login with 2 tenants emits PENDING_TENANT_SELECTION with selectionToken and availableTenants', async () => {
    const selection = makeSelectionStore();
    const { engine } = newEngine(selection);
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    selection.setMemberships(identity.id, [
      { tenantCode: 'acme', tenantName: 'Acme Inc' },
      { tenantCode: 'beta', tenantName: 'Beta LLC' },
    ]);

    const pending = await loginPendingToken(engine, 'alice');
    expect(pending.kind).toBe(PENDING_TENANT_SELECTION);
    expect(pending.code).toBe(409);
    expect(pending.selectionToken).toBeTruthy();
    // wire 锚：availableTenants 为 {id,code,name}[]——id 用 tenantCode、name 用 tenantName
    expect(pending.availableTenants).toEqual([
      { id: 'acme', code: 'acme', name: 'Acme Inc', logo: '' },
      { id: 'beta', code: 'beta', name: 'Beta LLC', logo: '' },
    ]);
  });

  it('login with 0 tenants yields session with empty tenantCode（平台管理员）', async () => {
    const selection = makeSelectionStore();
    const { engine } = newEngine(selection);
    const identity = await engine.register({ identifier: 'root', password: 'secret12' });
    selection.setMemberships(identity.id, []);

    const session = await engine.login({ identifier: 'root', password: 'secret12' });
    expect(session.principal.tenantCode).toBe('');
    expect((await engine.verify(session.token)).tenantCode).toBe('');
  });

  it('login with 1 tenant skips pending and freezes tenantCode', async () => {
    const selection = makeSelectionStore();
    const { engine } = newEngine(selection);
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    selection.setMemberships(identity.id, [{ tenantCode: 'acme', tenantName: 'Acme Inc' }]);

    const session = await engine.login({ identifier: 'alice', password: 'secret12' });
    expect(session.principal.tenantCode).toBe('acme');
    // 冻结进 opaque 会话行：verify 还原同形
    expect((await engine.verify(session.token)).tenantCode).toBe('acme');
  });

  it('租户门装配时 tenantCode 以门裁定为准，sessionEnricher 其余上下文照常冻结', async () => {
    const selection = makeSelectionStore();
    const { engine } = newEngine(selection, {
      sessionEnricher: (principal) => ({ ...principal, tier: 'tenant', dataScope: 'dept' }),
    });
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    selection.setMemberships(identity.id, [{ tenantCode: 'acme', tenantName: 'Acme Inc' }]);

    const session = await engine.login({ identifier: 'alice', password: 'secret12' });
    expect(session.principal.tenantCode).toBe('acme');
    expect(session.principal.tier).toBe('tenant');
    expect(session.principal.dataScope).toBe('dept');
  });
});

describe('LocalIamEngine selectTenant（0.6.0）', () => {
  it('selectTenant consumes selectionToken and freezes tenantCode into session', async () => {
    const selection = makeSelectionStore();
    const { engine } = newEngine(selection);
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    selection.setMemberships(identity.id, [
      { tenantCode: 'acme', tenantName: 'Acme Inc' },
      { tenantCode: 'beta', tenantName: 'Beta LLC' },
    ]);
    const pending = await loginPendingToken(engine, 'alice');

    const session = await engine.selectTenant({
      identifier: '',
      password: '',
      tenantCode: 'beta',
      selectionToken: pending.selectionToken,
    });
    expect(session.principal.tenantCode).toBe('beta');
    expect((await engine.verify(session.token)).tenantCode).toBe('beta');
  });

  it('selectTenant token reuse rejected（Review Focus #2：一次性语义）', async () => {
    const selection = makeSelectionStore();
    const { engine } = newEngine(selection);
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    selection.setMemberships(identity.id, [
      { tenantCode: 'acme', tenantName: 'Acme Inc' },
      { tenantCode: 'beta', tenantName: 'Beta LLC' },
    ]);
    const pending = await loginPendingToken(engine, 'alice');
    await engine.selectTenant({
      identifier: '',
      password: '',
      tenantCode: 'beta',
      selectionToken: pending.selectionToken,
    });

    // 同 token 二次 take → 401（终态 IamError，非 pending 门）
    let err: unknown;
    try {
      await engine.selectTenant({
        identifier: '',
        password: '',
        tenantCode: 'acme',
        selectionToken: pending.selectionToken,
      });
    } catch (e) {
      err = e;
    }
    expect(isIamError(err)).toBe(true);
    expect((err as { code: number }).code).toBe(401);
    expect(isIamPendingError(err)).toBe(false);
  });

  it('selectTenant unknown membership → 404（fail-closed：不归属即拒）', async () => {
    const selection = makeSelectionStore();
    const { engine } = newEngine(selection);
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    selection.setMemberships(identity.id, [
      { tenantCode: 'acme', tenantName: 'Acme Inc' },
      { tenantCode: 'beta', tenantName: 'Beta LLC' },
    ]);
    const pending = await loginPendingToken(engine, 'alice');

    await expect(
      engine.selectTenant({
        identifier: '',
        password: '',
        tenantCode: 'gamma',
        selectionToken: pending.selectionToken,
      }),
    ).rejects.toMatchObject({ code: 404 });
  });

  it('selectionToken 过 SELECTION_TOKEN_TTL_MS 即失效 → 401', async () => {
    let now = new Date('2026-11-12T10:00:00Z');
    const selection = makeSelectionStore();
    const { engine } = newEngine(selection, { now: () => now });
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    selection.setMemberships(identity.id, [
      { tenantCode: 'acme', tenantName: 'Acme Inc' },
      { tenantCode: 'beta', tenantName: 'Beta LLC' },
    ]);
    const pending = await loginPendingToken(engine, 'alice');

    now = new Date(now.getTime() + SELECTION_TOKEN_TTL_MS + 1);
    await expect(
      engine.selectTenant({
        identifier: '',
        password: '',
        tenantCode: 'beta',
        selectionToken: pending.selectionToken,
      }),
    ).rejects.toMatchObject({ code: 401 });
  });

  it('重认证路径（老仓 switch-tenant 语义）：identifier+password 校验后冻结所选租户；错密 401；双缺 400', async () => {
    const selection = makeSelectionStore();
    const { engine } = newEngine(selection);
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    selection.setMemberships(identity.id, [
      { tenantCode: 'acme', tenantName: 'Acme Inc' },
      { tenantCode: 'beta', tenantName: 'Beta LLC' },
    ]);

    const session = await engine.selectTenant({
      identifier: 'alice',
      password: 'secret12',
      tenantCode: 'acme',
    });
    expect(session.principal.tenantCode).toBe('acme');
    await expect(
      engine.selectTenant({ identifier: 'alice', password: 'wrong!', tenantCode: 'acme' }),
    ).rejects.toMatchObject({ code: 401 });
    await expect(
      engine.selectTenant({ identifier: '', password: '', tenantCode: 'acme' }),
    ).rejects.toMatchObject({ code: 400 });
  });

  it('未装配租户扩展恒 501（绝不静默降级）', async () => {
    const { engine } = newEngine(undefined);
    await engine.register({ identifier: 'alice', password: 'secret12' });
    await expect(
      engine.selectTenant({ identifier: 'alice', password: 'secret12', tenantCode: 'acme' }),
    ).rejects.toMatchObject({ code: 501 });
  });
});

describe('LocalIamEngine 租户门与其他登录路径（0.6.0）', () => {
  it('verifyMfa 完成后同口径进租户门（对位 uiam「MFA 后选租户」）', async () => {
    const selection = makeSelectionStore();
    const mfa = makeMfaStore();
    const identities = new MemoryIdentityStore();
    const engine = new LocalIamEngine(
      { bcryptCost: 4 },
      {
        identities,
        issuer: new OpaqueIssuer(new MemorySessionStore(), 3600_000),
        mfa,
        tenantSelectionStore: selection,
        pendingStore: new MemoryPendingTokenStore(),
      },
    );
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    mfa.enroll(identity.id);
    selection.setMemberships(identity.id, [
      { tenantCode: 'acme', tenantName: 'Acme Inc' },
      { tenantCode: 'beta', tenantName: 'Beta LLC' },
    ]);

    // 第一腿：login → MFA 门（先于租户门）
    const mfaPending = await loginPendingToken(engine, 'alice');
    expect(mfaPending.kind).toBe(PENDING_MFA);
    // 第二腿：verifyMfa 通过 → 租户门（多租户 → tenant pending）
    const code = generateTotp(RFC_SECRET, Date.now());
    let err: unknown;
    try {
      await engine.verifyMfa(mfaPending.mfaToken, code);
    } catch (e) {
      err = e;
    }
    expect(isIamPendingError(err)).toBe(true);
    const tenantPending = err as IamPendingError;
    expect(tenantPending.kind).toBe(PENDING_TENANT_SELECTION);
    expect(tenantPending.selectionToken).toBeTruthy();
    // 第三腿：selectionToken 免密选定租户 → 冻结会话
    const session = await engine.selectTenant({
      identifier: '',
      password: '',
      tenantCode: 'beta',
      selectionToken: tenantPending.selectionToken,
    });
    expect(session.principal.tenantCode).toBe('beta');
  });

  it('exchangeSession 信任缝不加租户门（内部缝，宿主自管归属）', async () => {
    const selection = makeSelectionStore();
    const { engine } = newEngine(selection);
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    selection.setMemberships(identity.id, [
      { tenantCode: 'acme', tenantName: 'Acme Inc' },
      { tenantCode: 'beta', tenantName: 'Beta LLC' },
    ]);

    const session = await engine.exchangeSession('alice');
    expect(session.principal.tenantCode).toBe('');
  });
});
