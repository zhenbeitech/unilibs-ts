/**
 * 信任缝测试（对位 Go 侧 engine_test.go 的 ExchangeSession / EnsureIdentity 用例）：
 * 无密码签发、404 口径（内部缝不防枚举）、get-or-create、空缺回填、
 * 并发建档撞唯一键转回填、空口令摘要身份不可口令登录。
 */

import { describe, expect, it } from 'vitest';

import { ERR_CONFLICT, IamError } from './api/index.ts';
import type { IdentityStore } from './api/index.ts';
import { LocalIamEngine } from './local/engine.ts';
import { MemoryIdentityStore, MemorySessionStore } from './local/memory-stores.ts';
import { OpaqueIssuer } from './local/token.ts';

function newEngine() {
  const identities = new MemoryIdentityStore();
  const engine = new LocalIamEngine(
    { bcryptCost: 4 },
    { identities, issuer: new OpaqueIssuer(new MemorySessionStore(), 3600_000) },
  );
  return { engine, identities };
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

describe('exchangeSession（无密码签发）', () => {
  it('宿主自验外部凭证后服务端内部签发；verify 正常还原', async () => {
    const { engine } = newEngine();
    await engine.register({ identifier: 'wx-openid-1', password: 'secret12' });
    const sess = await engine.exchangeSession('wx-openid-1');
    expect(sess.token).toBeTruthy();
    const p = await engine.verify(sess.token);
    expect(p.identifier).toBe('wx-openid-1');
  });

  it('未命中 → 404（内部缝无需防枚举，区别于 login 的 401）；空标识 → 400', async () => {
    const { engine } = newEngine();
    await expectIam(engine.exchangeSession('ghost'), 404);
    await expectIam(engine.exchangeSession(''), 400);
  });

  it('非活跃身份 → 403', async () => {
    const { engine, identities } = newEngine();
    const identity = await engine.register({ identifier: 'u', password: 'secret12' });
    await identities.update(identity.id, { status: 'banned' });
    await expectIam(engine.exchangeSession('u'), 403);
  });
});

describe('ensureIdentity（外部身份静默建档）', () => {
  it('未命中建档：状态 normal、无本地口令（口令登录恒 401）', async () => {
    const { engine } = newEngine();
    const identity = await engine.ensureIdentity({
      identifier: 'wx-openid-9',
      displayName: 'WeChat User',
      attributes: { source: 'wechat' },
    });
    expect(identity.status).toBe('normal');
    expect(identity.displayName).toBe('WeChat User');
    // 空口令摘要：任何口令比对必败（bcrypt 对空摘要恒 false）。
    await expectIam(engine.login({ identifier: 'wx-openid-9', password: 'whatever' }), 401);
    // 但信任缝可进。
    const sess = await engine.exchangeSession('wx-openid-9');
    await expect(engine.verify(sess.token)).resolves.toBeTruthy();
  });

  it('命中回填空缺：display_name/avatar 只补空值，不覆盖既有', async () => {
    const { engine, identities } = newEngine();
    const first = await engine.ensureIdentity({ identifier: 'ext-1', displayName: 'First', avatar: 'a.png' });
    expect(first.displayName).toBe('First');

    const again = await engine.ensureIdentity({ identifier: 'ext-1', displayName: 'Second', avatar: 'b.png' });
    expect(again.displayName).toBe('First'); // 既有值非空：不覆盖
    expect(again.avatar).toBe('a.png');

    // 清空 display_name 后再 ensure：回填新值。
    await identities.update(first.id, { displayName: '' });
    const refilled = await engine.ensureIdentity({ identifier: 'ext-1', displayName: 'Third' });
    expect(refilled.displayName).toBe('Third');
  });

  it('attributes 键级合并：只补缺失键，不动既有键', async () => {
    const { engine } = newEngine();
    await engine.ensureIdentity({ identifier: 'ext-2', attributes: { a: 1, b: 2 } });
    const again = await engine.ensureIdentity({ identifier: 'ext-2', attributes: { b: 99, c: 3 } });
    expect(again.attributes).toEqual({ a: 1, b: 2, c: 3 });
  });

  it('无空缺可补 → 零写放大直接读回；空标识 → 400', async () => {
    const { engine } = newEngine();
    const first = await engine.ensureIdentity({ identifier: 'ext-3', displayName: 'X' });
    const again = await engine.ensureIdentity({ identifier: 'ext-3', displayName: 'Y' });
    expect(again.displayName).toBe('X');
    expect(again.id).toBe(first.id);
    await expectIam(engine.ensureIdentity({ identifier: '' }), 400);
  });

  it('并发建档撞唯一键 → 重取转回填（不重复建）', async () => {
    const identities = new MemoryIdentityStore();
    const racing = new RaceOnCreateIdentityStore(identities);
    const engine = new LocalIamEngine(
      { bcryptCost: 4 },
      { identities: racing, issuer: new OpaqueIssuer(new MemorySessionStore(), 3600_000) },
    );
    const first = await engine.ensureIdentity({ identifier: 'ext-4', displayName: 'Winner' });
    // 第二次走建档路径时 create 撞键（存储里已有行）→ 收敛到回填。
    racing.failNextCreate = true;
    const second = await engine.ensureIdentity({ identifier: 'ext-4', displayName: 'Winner', avatar: 'w.png' });
    expect(second.id).toBe(first.id);
    expect(second.displayName).toBe('Winner');
    expect(await engine.count()).toBe(1);
  });
});

/** 包装存储：可指令性制造一次 create 冲突（模拟并发竞态输家）。 */
class RaceOnCreateIdentityStore implements IdentityStore {
  failNextCreate = false;

  constructor(private readonly inner: IdentityStore) {}

  async create(rec: Parameters<IdentityStore['create']>[0]): Promise<void> {
    if (this.failNextCreate) {
      this.failNextCreate = false;
      throw ERR_CONFLICT;
    }
    return this.inner.create(rec);
  }
  async get(id: string) {
    return this.inner.get(id);
  }
  async getByIdentifier(identifier: string) {
    return this.inner.getByIdentifier(identifier);
  }
  async listByIds(ids: string[]) {
    return this.inner.listByIds(ids);
  }
  async count() {
    return this.inner.count();
  }
  async update(id: string, fields: Parameters<IdentityStore['update']>[1]) {
    return this.inner.update(id, fields);
  }
}
