/**
 * 档案与口令操作测试：updateProfile 局部更新/Attributes 浅合并、
 * changePassword（验旧）、resetPassword（管理面免旧）、改密后的登录面变化。
 */

import { describe, expect, it } from 'vitest';

import { IamError } from './api/index.ts';
import { LocalIamEngine } from './local/engine.ts';
import { MemoryIdentityStore, MemorySessionStore } from './local/memory-stores.ts';
import { OpaqueIssuer } from './local/token.ts';

function newEngine(passwordMinLen = 6) {
  const identities = new MemoryIdentityStore();
  const engine = new LocalIamEngine(
    { bcryptCost: 4, passwordMinLen },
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

describe('updateProfile', () => {
  it('字段缺省 = 不改；携带 = 覆盖', async () => {
    const { engine } = newEngine();
    const identity = await engine.register({
      identifier: 'alice',
      password: 'secret12',
      displayName: 'Alice',
      email: 'old@acme.dev',
      attributes: { tier: 'gold', locale: 'zh' },
    });
    const updated = await engine.updateProfile(identity.id, {
      email: 'new@acme.dev',
      attributes: { locale: 'en', nickname: 'A' }, // 浅合并：locale 覆盖，tier 保留
    });
    expect(updated.displayName).toBe('Alice'); // 未携带不动
    expect(updated.email).toBe('new@acme.dev');
    expect(updated.attributes).toEqual({ tier: 'gold', locale: 'en', nickname: 'A' });
  });

  it('空请求零写放大：直接读回当前值', async () => {
    const { engine } = newEngine();
    const identity = await engine.register({ identifier: 'alice', password: 'secret12', displayName: 'Alice' });
    const same = await engine.updateProfile(identity.id, {});
    expect(same.displayName).toBe('Alice');
  });

  it('不存在的身份 → 404', async () => {
    const { engine } = newEngine();
    await expectIam(engine.updateProfile('missing', { displayName: 'X' }), 404);
  });
});

describe('changePassword', () => {
  it('验旧改新：改后新口令可登录、旧口令 401', async () => {
    const { engine } = newEngine();
    await engine.register({ identifier: 'alice', password: 'secret12' });
    await engine.changePassword('whatever', { oldPassword: 'x', newPassword: 'y' }).catch(() => {});
    const identity = await engine.getByIdentifier('alice');
    await engine.changePassword(identity.id, { oldPassword: 'secret12', newPassword: 'brand-new-9' });
    await expect(engine.login({ identifier: 'alice', password: 'brand-new-9' })).resolves.toBeTruthy();
    await expectIam(engine.login({ identifier: 'alice', password: 'secret12' }), 401);
  });

  it('旧口令错误 → 401；新口令过短 → 400（先于验旧）', async () => {
    const { engine } = newEngine();
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    await expectIam(
      engine.changePassword(identity.id, { oldPassword: 'wrong!', newPassword: 'brand-new-9' }),
      401,
    );
    await expectIam(engine.changePassword(identity.id, { oldPassword: 'wrong!', newPassword: 'abc' }), 400);
  });
});

describe('resetPassword（管理面）', () => {
  it('免旧口令重置；过短 → 400', async () => {
    const { engine } = newEngine();
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    await engine.resetPassword(identity.id, 'admin-set-7');
    await expect(engine.login({ identifier: 'alice', password: 'admin-set-7' })).resolves.toBeTruthy();
    await expectIam(engine.login({ identifier: 'alice', password: 'secret12' }), 401);
    await expectIam(engine.resetPassword(identity.id, 'abc'), 400);
  });
});

describe('内存身份存储（MemoryIdentityStore）', () => {
  it('update 按（类型化）白名单局部更新；attributes 整体替换', async () => {
    const { identities } = newEngine();
    await identities.create({
      id: 'i-1',
      identifier: 'u1',
      displayName: 'U',
      email: '',
      phone: '',
      avatar: '',
      status: 'normal',
      attributes: { a: 1 },
      passwordHash: 'h',
    });
    await identities.update('i-1', { displayName: 'V', attributes: { b: 2 } });
    const rec = await identities.get('i-1');
    expect(rec.displayName).toBe('V');
    expect(rec.attributes).toEqual({ b: 2 }); // 整体替换（引擎层做浅合并）
    await identities.update('i-1', { passwordHash: 'h2' });
    expect((await identities.get('i-1')).passwordHash).toBe('h2');
  });

  it('create 撞唯一标识 → 409；get 未命中 → 404；listByIds 入参序', async () => {
    const { identities } = newEngine();
    const rec = {
      id: 'i-1',
      identifier: 'u1',
      displayName: '',
      email: '',
      phone: '',
      avatar: '',
      status: 'normal',
      passwordHash: 'h',
    };
    await identities.create(rec);
    await expect(identities.create(rec)).rejects.toMatchObject({ code: 409 });
    await expect(identities.get('nope')).rejects.toMatchObject({ code: 404 });
    await expect(identities.getByIdentifier('nope')).rejects.toMatchObject({ code: 404 });
    await identities.create({ ...rec, id: 'i-2', identifier: 'u2' });
    expect((await identities.listByIds(['i-2', 'i-x', 'i-1'])).map((r) => r.id)).toEqual(['i-2', 'i-1']);
    expect(await identities.count()).toBe(2);
  });

  it('节流计数窗口语义（存储级）', async () => {
    const now = new Date('2026-10-06T10:00:00Z');
    const store = new MemoryIdentityStore();
    await store.recordLoginFailure('u', now, 15 * 60_000);
    await store.recordLoginFailure('u', new Date(now.getTime() + 60_000), 15 * 60_000);
    expect(await store.countLoginFailures('u', new Date(now.getTime() + 120_000), 15 * 60_000)).toBe(2);
    // 窗口外计数归零；窗口外再记一次重置为 1。
    expect(await store.countLoginFailures('u', new Date(now.getTime() + 20 * 60_000), 15 * 60_000)).toBe(0);
    await store.recordLoginFailure('u', new Date(now.getTime() + 20 * 60_000), 15 * 60_000);
    expect(await store.countLoginFailures('u', new Date(now.getTime() + 21 * 60_000), 15 * 60_000)).toBe(1);
    await store.clearLoginFailures('u');
    expect(await store.countLoginFailures('u', new Date(now.getTime() + 21 * 60_000), 15 * 60_000)).toBe(0);
  });
});
