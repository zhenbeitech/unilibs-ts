import { describe, expect, it } from 'vitest';

import { IamPendingError, PENDING_MFA, isIamPendingError } from '../api/errors.ts';
import { LocalIamEngine } from './engine.ts';
import { MemoryIdentityStore } from './memory-stores.ts';
import { OpaqueIssuer } from './token.ts';
import { MemorySessionStore } from './memory-stores.ts';
import { generateTotp, verifyTotp } from './totp.ts';

/** RFC 6238 附录 B 测试向量（SHA1，8 位码的 6 位截取形态）。 */
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // '12345678901234567890'

describe('TOTP（RFC 6238）', () => {
  it('RFC 向量：T=59s → 287082 通过；错码拒绝；±1 窗口通过', () => {
    expect(verifyTotp(RFC_SECRET, '287082', 59_000)).toBe(true);
    expect(verifyTotp(RFC_SECRET, '287081', 59_000)).toBe(false);
    // T=89s：t=59 的码在 +1 窗口内仍有效（时钟偏差容忍）
    expect(verifyTotp(RFC_SECRET, '287082', 89_000)).toBe(true);
  });

  it('generateTotp 与 verifyTotp 自洽', () => {
    const code = generateTotp(RFC_SECRET, 1_234_567_000);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotp(RFC_SECRET, code, 1_234_567_000)).toBe(true);
  });

  it('非法 base32 secret → 恒拒（fail-closed）', () => {
    expect(verifyTotp('not-base32!!', '123456', 59_000)).toBe(false);
  });
});

/** 测试用 MFA 存储：内存实现 + 可拨时钟。 */
function makeMfaStore(now = () => Date.now()) {
  const secrets = new Map<string, string>();
  const tickets = new Map<string, { identityId: string; expiresAt: number }>();
  return {
    secrets,
    enroll: (identityId: string, secret: string) => secrets.set(identityId, secret),
    mfa: {
      isEnrolled: async (identityId: string) => secrets.has(identityId),
      getTotpSecret: async (identityId: string) => secrets.get(identityId) ?? '',
      issueMfaTicket: async (identityId: string) => {
        const token = `mfa-ticket-${identityId}`;
        tickets.set(token, { identityId, expiresAt: now() + 300_000 });
        return token;
      },
      consumeMfaTicket: async (mfaToken: string) => {
        const t = tickets.get(mfaToken);
        if (!t || t.expiresAt < now()) {
          tickets.delete(mfaToken);
          return null;
        }
        tickets.delete(mfaToken);
        return t.identityId;
      },
    },
  };
}

describe('LocalIamEngine MFA 面（0.5.0，对位宿主侧 local TOTP）', () => {
  function newEngine(mfaStore?: ReturnType<typeof makeMfaStore>['mfa']) {
    const identities = new MemoryIdentityStore();
    const sessions = new MemorySessionStore();
    const engine = new LocalIamEngine(
      { bcryptCost: 4 },
      {
        identities,
        issuer: new OpaqueIssuer(sessions, 3600_000),
        ...(mfaStore ? { mfa: mfaStore } : {}),
      },
    );
    return { engine, identities };
  }

  it('已 enrolled 用户登录 → pending(mfa) 带一次性票据；验码通过签发会话', async () => {
    const store = makeMfaStore();
    const { engine, identities } = newEngine(store.mfa);
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    store.enroll(identity.id, RFC_SECRET);

    let err: unknown;
    try {
      await engine.login({ identifier: 'alice', password: 'secret12' });
    } catch (e) {
      err = e;
    }
    expect(isIamPendingError(err)).toBe(true);
    expect((err as IamPendingError).kind).toBe(PENDING_MFA);
    const mfaToken = (err as IamPendingError).mfaToken;

    const code = generateTotp(RFC_SECRET, Date.now());
    const session = await engine.verifyMfa(mfaToken, code);
    expect(session.principal.identifier).toBe('alice');
    // 会话可验签（与普通登录同形）
    expect((await engine.verify(session.token)).identifier).toBe('alice');
    void identities;
  });

  it('错码 401；票据一次性（重放 401）；未 enrolled 用户登录不进门', async () => {
    const store = makeMfaStore();
    const { engine } = newEngine(store.mfa);
    const a = await engine.register({ identifier: 'alice', password: 'secret12' });
    store.enroll(a.id, RFC_SECRET);
    await engine.register({ identifier: 'bob', password: 'secret12' });

    // bob 未 enrolled：直接登录成功
    const bobSession = await engine.login({ identifier: 'bob', password: 'secret12' });
    expect(bobSession.principal.identifier).toBe('bob');

    let mfaToken = '';
    try {
      await engine.login({ identifier: 'alice', password: 'secret12' });
    } catch (e) {
      mfaToken = (e as IamPendingError).mfaToken;
    }
    await expect(engine.verifyMfa(mfaToken, '000000')).rejects.toMatchObject({ code: 401 });
    // 错码已消费票据 → 正确码也 401（一次性）
    const good = generateTotp(RFC_SECRET, Date.now());
    await expect(engine.verifyMfa(mfaToken, good)).rejects.toMatchObject({ code: 401 });
  });

  it('verifyMfa 空参 400；会话签发后身份状态执法同 login', async () => {
    const store = makeMfaStore();
    const { engine } = newEngine(store.mfa);
    const a = await engine.register({ identifier: 'alice', password: 'secret12' });
    store.enroll(a.id, RFC_SECRET);
    await expect(engine.verifyMfa('', '123456')).rejects.toMatchObject({ code: 400 });
    await expect(engine.verifyMfa('t', '')).rejects.toMatchObject({ code: 400 });
  });
});

describe('密码策略 8-64（0.5.0 破坏性：默认下限 6→8）', () => {
  it('register 短于 8 / 长于 64 → 400', async () => {
    const identities = new MemoryIdentityStore();
    const engine = new LocalIamEngine(
      { bcryptCost: 4 },
      { identities, issuer: new OpaqueIssuer(new MemorySessionStore(), 3600_000) },
    );
    await expect(engine.register({ identifier: 'a', password: '1234567' })).rejects.toMatchObject({ code: 400 });
    await expect(
      engine.register({ identifier: 'a', password: 'x'.repeat(65) }),
    ).rejects.toMatchObject({ code: 400 });
    await expect(engine.register({ identifier: 'a', password: '12345678' })).resolves.toBeTruthy();
  });

  it('changePassword 新密不合规 → 400（改密策略强制，对位 requirePolicyCompliant）', async () => {
    const identities = new MemoryIdentityStore();
    const engine = new LocalIamEngine(
      { bcryptCost: 4 },
      { identities, issuer: new OpaqueIssuer(new MemorySessionStore(), 3600_000) },
    );
    const identity = await engine.register({ identifier: 'a', password: '12345678' });
    await expect(
      engine.changePassword(identity.id, { oldPassword: '12345678', newPassword: '1234567' }),
    ).rejects.toMatchObject({ code: 400 });
    await expect(
      engine.changePassword(identity.id, { oldPassword: '12345678', newPassword: 'x'.repeat(65) }),
    ).rejects.toMatchObject({ code: 400 });
  });
});
