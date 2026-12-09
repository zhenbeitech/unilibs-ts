/**
 * 会话语义测试（对位 Go 侧 session_test.go）：固定过期 / 滑动续期 /
 * 全端踢出 / 惰性清理，以及内存会话存储的到期行为。
 */

import { describe, expect, it } from 'vitest';

import { IamError } from './api/index.ts';
import { LocalIamEngine } from './local/engine.ts';
import { MemoryIdentityStore, MemorySessionStore } from './local/memory-stores.ts';
import { OpaqueIssuer } from './local/token.ts';

const HOUR = 3600_000;

function newClockEngine(ttlMs: number, sliding = false) {
  let now = new Date('2026-10-06T10:00:00Z');
  const identities = new MemoryIdentityStore(() => now);
  const sessions = new MemorySessionStore(() => now);
  const engine = new LocalIamEngine(
    { bcryptCost: 4, tokenTtlMs: ttlMs, tokenSliding: sliding },
    { identities, issuer: new OpaqueIssuer(sessions, ttlMs, sliding), now: () => now },
  );
  return {
    engine,
    sessions,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}

async function expectIam(p: Promise<unknown>, code: number): Promise<void> {
  await p.then(
    () => {
      throw new Error(`expected IamError ${code}, got success`);
    },
    (err: unknown) => {
      expect(err).toBeInstanceOf(IamError);
      expect((err as IamError).code).toBe(code);
    },
  );
}

async function loginToken(engine: LocalIamEngine, identifier = 'alice'): Promise<string> {
  await engine.register({ identifier, password: 'secret12' });
  return (await engine.login({ identifier, password: 'secret12' })).token;
}

describe('opaque 会话语义', () => {
  it('固定过期（默认）：TTL 内有效，超时 → 401', async () => {
    const { engine, advance } = newClockEngine(HOUR);
    const token = await loginToken(engine);
    advance(HOUR - 1);
    await expect(engine.verify(token)).resolves.toBeTruthy();
    advance(2); // 越过 TTL
    await expectIam(engine.verify(token), 401);
  });

  it('滑动续期：活跃即续命，连续不活跃满 TTL 失效', async () => {
    const { engine, advance } = newClockEngine(HOUR, true);
    const token = await loginToken(engine);
    // 每 50 分钟活跃一次，连续 3 轮（总时长 150min ≫ 60min TTL）仍然有效。
    for (let i = 0; i < 3; i++) {
      advance(50 * 60_000);
      await expect(engine.verify(token)).resolves.toBeTruthy();
    }
    // 连续不活跃满 TTL → 失效。
    advance(HOUR + 1);
    await expectIam(engine.verify(token), 401);
  });

  it('过期会话被惰性清理（get 顺带删行）', async () => {
    const { engine, sessions, advance } = newClockEngine(HOUR, true);
    const token = await loginToken(engine);
    advance(HOUR + 1);
    await expectIam(engine.verify(token), 401);
    // 过期后 touch 不复活（幂等 no-op）；再等一个 TTL 仍 401。
    await expect(sessions.touchSession(token, new Date('2026-10-06T23:00:00Z'))).resolves.toBeUndefined();
    advance(HOUR);
    await expectIam(engine.verify(token), 401);
  });

  it('deleteByIdentity 全端踢出：某身份全部会话作废，他人会话不受影响', async () => {
    const { engine, sessions } = newClockEngine(HOUR);
    const aliceToken = await loginToken(engine, 'alice');
    const bobToken = await loginToken(engine, 'bob');
    const aliceId = (await engine.getByIdentifier('alice')).id;
    await sessions.deleteByIdentity(aliceId);
    await expectIam(engine.verify(aliceToken), 401);
    await expect(engine.verify(bobToken)).resolves.toBeTruthy();
  });

  it('同身份多次登录持多个并行会话，互不影响', async () => {
    const { engine } = newClockEngine(HOUR);
    await engine.register({ identifier: 'alice', password: 'secret12' });
    const s1 = await engine.login({ identifier: 'alice', password: 'secret12' });
    const s2 = await engine.login({ identifier: 'alice', password: 'secret12' });
    expect(s1.token).not.toBe(s2.token);
    await engine.logout(s1.token);
    await expectIam(engine.verify(s1.token), 401);
    await expect(engine.verify(s2.token)).resolves.toBeTruthy();
  });
});

describe('内存会话存储（MemorySessionStore）', () => {
  it('get 到期即 404；touch 只改写未过期行', async () => {
    let now = new Date('2026-10-06T10:00:00Z');
    const store = new MemorySessionStore(() => now);
    const base = {
      identityId: 'i-1',
      permissionCodes: ['a:b'],
      backendTier: '',
      tenantCode: '',
      dataScope: '',
      principalType: '',
      createdAt: now,
    };
    await store.create({ ...base, id: 'tok-1', expiresAt: new Date(now.getTime() + HOUR) });
    now = new Date(now.getTime() + HOUR + 1);
    await expect(store.get('tok-1')).rejects.toMatchObject({ code: 404 });
    // 未过期行可续期。
    await store.create({ ...base, id: 'tok-2', expiresAt: new Date(now.getTime() + HOUR) });
    await store.touchSession('tok-2', new Date(now.getTime() + 2 * HOUR));
    now = new Date(now.getTime() + 90 * 60_000); // 原 TTL 已过、续期后未到
    const sess = await store.get('tok-2');
    expect(sess.id).toBe('tok-2');
    expect(sess.permissionCodes).toEqual(['a:b']);
  });

  it('delete 幂等；未知令牌 touch 幂等', async () => {
    const store = new MemorySessionStore();
    await expect(store.delete('nope')).resolves.toBeUndefined();
    await expect(store.touchSession('nope', new Date())).resolves.toBeUndefined();
    await expect(store.get('nope')).rejects.toMatchObject({ code: 404 });
  });
});
