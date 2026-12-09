/**
 * refresh 契约面测试（0.6.0，「验签即续期，返还同 token」语义）：滑动续期同 token /
 * 过期未知 401 / 无滑动能力仅确认未过期（不续命）。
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
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
    now: () => now,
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

describe('refresh 契约（local 引擎，0.6.0）', () => {
  it('refresh touches sliding session and returns same token', async () => {
    const { engine, advance, now } = newClockEngine(HOUR, true);
    const token = await loginToken(engine);
    advance(30 * 60_000);
    const s = await engine.refresh(token);
    // 同 token 原样返回；principal 全量重建（identifier/冻结权限码就位）。
    expect(s.token).toBe(token);
    expect(s.principal.identifier).toBe('alice');
    expect(s.principal.tenantCode).toBe('');
    // 续期后的过期时刻 = now + TTL（与会话行被 touch 写入的值一致）。
    expect(new Date(s.expiresAt).getTime()).toBe(now().getTime() + HOUR);
    // 滑动生效：距登录已 70min > 原 TTL，refresh 后会话仍存活。
    advance(40 * 60_000);
    await expect(engine.verify(token)).resolves.toBeTruthy();
  });

  it('refresh expired/unknown → 401', async () => {
    const { engine, advance } = newClockEngine(HOUR, true);
    const token = await loginToken(engine);
    advance(HOUR + 1);
    await expectIam(engine.refresh(token), 401); // 已过期
    await expectIam(engine.refresh('unknown-token'), 401); // 未知令牌
  });

  it('无滑动能力（非 sliding）不续命：仅确认未过期并返回会话，原 TTL 照常失效', async () => {
    const { engine, advance } = newClockEngine(HOUR, false);
    const token = await loginToken(engine);
    advance(HOUR - 1);
    const s = await engine.refresh(token);
    expect(s.token).toBe(token);
    // 未被续命：越过原签发 TTL 即失效。
    advance(2);
    await expectIam(engine.verify(token), 401);
  });
});
