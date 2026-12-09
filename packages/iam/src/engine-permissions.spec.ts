/**
 * 权限码语义测试（对位 Go 侧 permission_test.go / session_test.go 相关分支）：
 * 登录时冻结（opaque）、三来源并集去重排序、resolver 出错兜底空集、
 * 角色面 501、角色变更不影响已签发 opaque 会话。
 */

import { describe, expect, it } from 'vitest';

import { IamError, PermissionRegistry } from './api/index.ts';
import { LocalIamEngine } from './local/engine.ts';
import {
  MemoryIdentityStore,
  MemoryRoleAssignmentStore,
  MemorySessionStore,
} from './local/memory-stores.ts';
import { OpaqueIssuer } from './local/token.ts';
import type { PermissionResolver } from './local/stores.ts';

function newEngine(opts: { registry?: PermissionRegistry; resolver?: PermissionResolver; withRoles?: boolean } = {}) {
  const identities = new MemoryIdentityStore();
  const sessions = new MemorySessionStore();
  const roles = opts.withRoles === false ? undefined : new MemoryRoleAssignmentStore();
  const engine = new LocalIamEngine(
    { bcryptCost: 4 },
    {
      identities,
      issuer: new OpaqueIssuer(sessions, 3600_000),
      roles,
      registry: opts.registry,
      resolver: opts.resolver,
    },
  );
  // withRoles:false 的用例不消费 roles，收窄返回类型便于其余用例直接使用。
  return { engine, identities, roles: roles as MemoryRoleAssignmentStore };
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

describe('权限码三来源并集', () => {
  it('注册表展开 ∪ resolver 追加，去重排序', async () => {
    const registry = new PermissionRegistry();
    registry.registerRole('editor', ['doc:write', 'doc:read']);
    registry.registerRole('viewer', ['doc:read']);
    const resolver: PermissionResolver = async () => ['biz:extra', 'doc:read'];
    const { engine, roles } = newEngine({ registry, resolver });
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    await roles.setRoleNames(identity.id, ['editor', 'viewer']);
    const sess = await engine.login({ identifier: 'alice', password: 'secret12' });
    expect(sess.principal.permissionCodes).toEqual(['biz:extra', 'doc:read', 'doc:write']);
  });

  it('resolver 抛错 → 该次解析按空集兜底（登录仍成功）', async () => {
    const resolver: PermissionResolver = async () => {
      throw new Error('biz db down');
    };
    const { engine } = newEngine({ resolver });
    await engine.register({ identifier: 'alice', password: 'secret12' });
    const sess = await engine.login({ identifier: 'alice', password: 'secret12' });
    expect(sess.principal.permissionCodes).toEqual([]);
  });

  it('角色存储读取失败 → 空集兜底', async () => {
    const registry = new PermissionRegistry();
    registry.registerRole('editor', ['doc:write']);
    const failingRoles = {
      listRoleNames: async () => {
        throw new Error('role db down');
      },
      setRoleNames: async () => {},
    };
    const identities = new MemoryIdentityStore();
    const engine = new LocalIamEngine(
      { bcryptCost: 4 },
      {
        identities,
        issuer: new OpaqueIssuer(new MemorySessionStore(), 3600_000),
        roles: failingRoles,
        registry,
      },
    );
    await engine.register({ identifier: 'alice', password: 'secret12' });
    const sess = await engine.login({ identifier: 'alice', password: 'secret12' });
    expect(sess.principal.permissionCodes).toEqual([]);
  });

  it('无角色存储且无 resolver → 空集', async () => {
    const { engine } = newEngine({ withRoles: false });
    await engine.register({ identifier: 'alice', password: 'secret12' });
    const sess = await engine.login({ identifier: 'alice', password: 'secret12' });
    expect(sess.principal.permissionCodes).toEqual([]);
  });
});

describe('opaque 登录冻结语义', () => {
  it('登录后角色变更不影响已签发会话；重登后生效', async () => {
    const registry = new PermissionRegistry();
    registry.registerRole('editor', ['doc:write']);
    registry.registerRole('viewer', ['doc:read']);
    const { engine, roles } = newEngine({ registry });
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    await roles.setRoleNames(identity.id, ['editor']);
    const sess = await engine.login({ identifier: 'alice', password: 'secret12' });

    await roles.setRoleNames(identity.id, ['viewer']);
    const stillOld = await engine.verify(sess.token);
    expect(stillOld.permissionCodes).toEqual(['doc:write']); // 冻结在签发时

    const relogged = await engine.login({ identifier: 'alice', password: 'secret12' });
    expect(relogged.principal.permissionCodes).toEqual(['doc:read']); // 下次登录生效
  });

  it('授空角色集 = 清空（整体替换语义）', async () => {
    const registry = new PermissionRegistry();
    registry.registerRole('editor', ['doc:write']);
    const { engine, roles } = newEngine({ registry });
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    await roles.setRoleNames(identity.id, ['editor']);
    await roles.setRoleNames(identity.id, []);
    expect(await engine.listRoleNames(identity.id)).toEqual([]);
    const sess = await engine.login({ identifier: 'alice', password: 'secret12' });
    expect(sess.principal.permissionCodes).toEqual([]);
  });
});

describe('角色治理面', () => {
  it('未装配角色存储：assignRoles / listRoleNames → 501（明确失败，不静默）', async () => {
    const { engine } = newEngine({ withRoles: false });
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    await expectIam(engine.assignRoles(identity.id, ['editor']), 501);
    await expectIam(engine.listRoleNames(identity.id), 501);
  });

  it('装配后：整体替换 + 读回', async () => {
    const { engine, roles } = newEngine();
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    await engine.assignRoles(identity.id, ['b-role', 'a-role']);
    expect(await engine.listRoleNames(identity.id)).toEqual(['a-role', 'b-role']);
    await engine.assignRoles(identity.id, ['c-role']);
    expect(await engine.listRoleNames(identity.id)).toEqual(['c-role']);
  });
});
