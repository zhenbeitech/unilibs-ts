/**
 * 内核生命周期测试：register → login → verify → logout 全链路与边界语义
 * （401 不泄露存在性、非活跃 403、口令摘要不出面）。
 * 对位 Go 侧 engine_test.go 的内核用例。
 */

import { beforeEach, describe, expect, it } from 'vitest';

import { IamError, STATUS_NORMAL } from './api/index.ts';
import { LocalIamEngine } from './local/engine.ts';
import { MemoryIdentityStore, MemorySessionStore } from './local/memory-stores.ts';
import { OpaqueIssuer } from './local/token.ts';
import type { IdentityStore } from './api/index.ts';

const COST = 4; // 测试降 cost 提速（默认 10 的语义在 config 测试锁）

function newEngine() {
  const identities = new MemoryIdentityStore();
  const sessions = new MemorySessionStore();
  const engine = new LocalIamEngine(
    { bcryptCost: COST },
    { identities, issuer: new OpaqueIssuer(sessions, 7 * 24 * 3600_000) },
  );
  return { engine, identities, sessions };
}

/** 拨钟引擎：expiry / TTL 语义用。 */
function newClockEngine(ttlMs: number, sliding = false) {
  let now = new Date('2026-10-06T10:00:00Z');
  const identities = new MemoryIdentityStore(() => now);
  const sessions = new MemorySessionStore(() => now);
  const engine = new LocalIamEngine(
    { bcryptCost: COST, tokenTtlMs: ttlMs, tokenSliding: sliding },
    { identities, issuer: new OpaqueIssuer(sessions, ttlMs, sliding), now: () => now },
  );
  return {
    engine,
    identities,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}

describe('register', () => {
  let engine: LocalIamEngine;
  beforeEach(() => {
    ({ engine } = newEngine());
  });

  it('建档成功：uuid、状态 normal、口令摘要不外泄', async () => {
    const identity = await engine.register({
      identifier: 'alice@acme.dev',
      password: 'secret12',
      displayName: 'Alice',
      email: 'alice@acme.dev',
      attributes: { nickname: 'A' },
    });
    expect(identity.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(identity.status).toBe(STATUS_NORMAL);
    expect(identity.displayName).toBe('Alice');
    expect(identity.attributes).toEqual({ nickname: 'A' });
    // 口令摘要绝不出现在 register/get 返回面。
    expect('passwordHash' in identity).toBe(false);
    expect(JSON.stringify(identity)).not.toContain('secret12');
  });

  it('空 identifier 或短口令 → 400；不落库', async () => {
    await expectIam(engine.register({ identifier: '', password: 'secret12' }), 400);
    await expectIam(engine.register({ identifier: 'a@b.c', password: 'abc' }), 400);
    expect(await engine.count()).toBe(0);
  });

  it('撞唯一标识 → 409', async () => {
    await engine.register({ identifier: 'dup@acme.dev', password: 'secret12' });
    await expectIam(engine.register({ identifier: 'dup@acme.dev', password: 'secret22' }), 409);
    expect(await engine.count()).toBe(1);
  });
});

describe('login / verify / logout（opaque 默认模式）', () => {

  it('sessionEnricher：登录时回填的 tier/tenantCode 冻结进会话，verify 原样还原（0.4.5）', async () => {
    const identities = new MemoryIdentityStore();
    const sessions = new MemorySessionStore();
    const engine = new LocalIamEngine({ bcryptCost: 4 }, {
      identities,
      issuer: new OpaqueIssuer(sessions, 3600_000),
      sessionEnricher: (principal) => ({ ...principal, tenantCode: 'acme', tier: 'enterprise' }),
    });
    await engine.register({ identifier: 'alice', password: 'secret12' });
    const sess = await engine.login({ identifier: 'alice', password: 'secret12' });
    expect(sess.principal.tenantCode).toBe('acme');
    expect(sess.principal.tier).toBe('enterprise');
    const back = await engine.verify(sess.token);
    expect(back.tenantCode).toBe('acme');
    expect(back.tier).toBe('enterprise');
  });

  it('登录成功：签发令牌、过期时刻 = now + TTL、Principal 带身份与（空）权限码', async () => {
    const { engine } = newClockEngine(3600_000);
    await engine.register({ identifier: 'alice', password: 'secret12', displayName: 'Alice' });
    const sess = await engine.login({ identifier: 'alice', password: 'secret12' });
    expect(sess.token).toMatch(/^[0-9a-f-]{36}$/); // opaque = UUID 令牌
    expect(sess.expiresAt).toBe('2026-10-06T11:00:00.000Z');
    expect(sess.principal.identifier).toBe('alice');
    expect(sess.principal.displayName).toBe('Alice');
    expect(sess.principal.permissionCodes).toEqual([]);

    const p = await engine.verify(sess.token);
    expect(p.id).toBe(sess.principal.id);
    expect(p.sessionId).toBe(sess.token); // opaque：会话行 id 即令牌
    expect(p.tier).toBe('');
    expect(p.tenantCode).toBe('');
    expect(p.principalType).toBe('');
  });

  it('凭证错 / 标识未命中同为 401（不泄露账号是否存在）', async () => {
    const { engine } = newEngine();
    await engine.register({ identifier: 'alice', password: 'secret12' });
    await expectIam(engine.login({ identifier: 'alice', password: 'wrongpw' }), 401);
    await expectIam(engine.login({ identifier: 'ghost', password: 'whatever' }), 401);
  });

  it('空 identifier → 400', async () => {
    const { engine } = newEngine();
    await expectIam(engine.login({ identifier: '', password: 'x' }), 400);
  });

  it('非活跃身份（正确口令）→ 403', async () => {
    const { engine, identities } = newEngine();
    const identity = await engine.register({ identifier: 'bob', password: 'secret12' });
    await identities.update(identity.id, { status: 'suspended' });
    await expectIam(engine.login({ identifier: 'bob', password: 'secret12' }), 403);
  });

  it('verify：非活跃身份 → 403（令牌有效也断流）；身份已删 → 401', async () => {
    const { engine, identities, sessions } = newEngine();
    await engine.register({ identifier: 'bob', password: 'secret12' });
    const sess = await engine.login({ identifier: 'bob', password: 'secret12' });

    await identities.update(sess.principal.id, { status: 'suspended' });
    await expectIam(engine.verify(sess.token), 403);

    // 身份删除：共享同一会话存储、身份存储视角里该身份不存在 → 401。
    await identities.update(sess.principal.id, { status: STATUS_NORMAL });
    const evicting = new LocalIamEngine(
      { bcryptCost: COST },
      {
        identities: new EvictingIdentityStore(identities, [sess.principal.id]),
        issuer: new OpaqueIssuer(sessions, 3600_000),
      },
    );
    await expectIam(evicting.verify(sess.token), 401);
  });

  it('logout 吊销 opaque 会话（幂等）；垃圾令牌 verify → 401', async () => {
    const { engine } = newEngine();
    await engine.register({ identifier: 'alice', password: 'secret12' });
    const sess = await engine.login({ identifier: 'alice', password: 'secret12' });
    await engine.logout(sess.token);
    await expectIam(engine.verify(sess.token), 401);
    await expect(engine.logout(sess.token)).resolves.toBeUndefined(); // 幂等
    await expectIam(engine.verify('not-a-token'), 401);
  });

  it('get / getByIdentifier / listByIds / count 读面', async () => {
    const { engine } = newEngine();
    const a = await engine.register({ identifier: 'a', password: 'secret12' });
    const b = await engine.register({ identifier: 'b', password: 'secret12' });
    expect((await engine.getByIdentifier('a')).id).toBe(a.id);
    expect(await engine.listByIds([b.id, 'missing', a.id])).toHaveLength(2);
    expect((await engine.listByIds([b.id, 'missing', a.id]))[0].id).toBe(b.id); // 入参序
    await expectIam(engine.get('missing'), 404);
    await expectIam(engine.getByIdentifier('ghost'), 404);
    expect(await engine.count()).toBe(2);
  });
});

/** 包装存储：byId 里的指定身份对 get() 表现为不存在（模拟身份删除）。 */
class EvictingIdentityStore implements IdentityStore {
  constructor(
    private readonly inner: IdentityStore,
    private readonly evicted: string[],
  ) {}

  async get(id: string) {
    if (this.evicted.includes(id)) throw err404();
    return this.inner.get(id);
  }
  async create(rec: Parameters<IdentityStore['create']>[0]) {
    return this.inner.create(rec);
  }
  async getByIdentifier(id: string) {
    return this.inner.getByIdentifier(id);
  }
  async listByIds(ids: string[]) {
    const rows = await this.inner.listByIds(ids);
    return rows.filter((r) => !this.evicted.includes(r.id));
  }
  async count() {
    return this.inner.count();
  }
  async update(id: string, fields: Parameters<IdentityStore['update']>[1]) {
    return this.inner.update(id, fields);
  }
}

const err404 = (): IamError => new IamError(404, 'not found');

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
