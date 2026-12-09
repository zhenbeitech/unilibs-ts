/**
 * 登录节流测试（对位 Go 侧 throttle_test.go）：
 * 锁定（正确口令也 429）、成功清零、窗口衰减、显式关闭、未命中标识不计失败。
 */

import { describe, expect, it } from 'vitest';

import { IamError } from './api/index.ts';
import { LocalIamEngine } from './local/engine.ts';
import { MemoryIdentityStore, MemorySessionStore } from './local/memory-stores.ts';
import { OpaqueIssuer } from './local/token.ts';

const WINDOW = 15 * 60_000;

function newClockEngine(loginMaxFailures?: number) {
  let now = new Date('2026-10-06T10:00:00Z');
  const identities = new MemoryIdentityStore(() => now);
  const sessions = new MemorySessionStore(() => now);
  const engine = new LocalIamEngine(
    { bcryptCost: 4, loginMaxFailures, loginFailWindowMs: WINDOW },
    { identities, issuer: new OpaqueIssuer(sessions, 3600_000), now: () => now },
  );
  return {
    engine,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}

async function wrongPassword(engine: LocalIamEngine, identifier: string): Promise<void> {
  await engine.login({ identifier, password: 'wrong!' }).catch((err: unknown) => {
    if (!(err instanceof IamError) || err.code !== 401) throw err;
  });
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

describe('登录节流', () => {
  it('默认上限：窗口内 5 次失败后锁定——正确口令也 429', async () => {
    const { engine } = newClockEngine();
    await engine.register({ identifier: 'alice', password: 'secret12' });
    // 4 次失败后第 5 次尝试（正确口令）仍可进（4 < 5）。
    for (let i = 0; i < 4; i++) await wrongPassword(engine, 'alice');
    await expect(engine.login({ identifier: 'alice', password: 'secret12' })).resolves.toBeTruthy();
    // 成功已清零：再 4 次失败 + 第 5 次正确口令 → 仍可进。
    for (let i = 0; i < 4; i++) await wrongPassword(engine, 'alice');
    await expect(engine.login({ identifier: 'alice', password: 'secret12' })).resolves.toBeTruthy();
    // 连续 5 次失败后锁定：第 6 次即使口令正确也 429。
    for (let i = 0; i < 5; i++) await wrongPassword(engine, 'alice');
    await expectIam(engine.login({ identifier: 'alice', password: 'secret12' }), 429);
  });

  it('窗口衰减：距上次失败超窗后计数归零，正确口令可进', async () => {
    const { engine, advance } = newClockEngine();
    await engine.register({ identifier: 'alice', password: 'secret12' });
    for (let i = 0; i < 5; i++) await wrongPassword(engine, 'alice');
    await expectIam(engine.login({ identifier: 'alice', password: 'secret12' }), 429);
    advance(WINDOW + 1);
    await expect(engine.login({ identifier: 'alice', password: 'secret12' })).resolves.toBeTruthy();
  });

  it('未命中标识不计失败（防撒网灌计数表）：大量未知标识撞库后正常登录不受影响', async () => {
    const { engine } = newClockEngine();
    await engine.register({ identifier: 'alice', password: 'secret12' });
    for (let i = 0; i < 20; i++) {
      await wrongPassword(engine, `ghost-${i}`);
    }
    await expect(engine.login({ identifier: 'alice', password: 'secret12' })).resolves.toBeTruthy();
  });

  it('显式关闭（loginMaxFailures < 0）：任意次失败后正确口令仍可进', async () => {
    const { engine } = newClockEngine(-1);
    await engine.register({ identifier: 'alice', password: 'secret12' });
    for (let i = 0; i < 12; i++) await wrongPassword(engine, 'alice');
    await expect(engine.login({ identifier: 'alice', password: 'secret12' })).resolves.toBeTruthy();
  });

  it('自定上限（3 次）生效', async () => {
    const { engine } = newClockEngine(3);
    await engine.register({ identifier: 'alice', password: 'secret12' });
    for (let i = 0; i < 3; i++) await wrongPassword(engine, 'alice');
    await expectIam(engine.login({ identifier: 'alice', password: 'secret12' }), 429);
  });
});
