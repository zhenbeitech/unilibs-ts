import nodeHttp from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ERR_NOT_FOUND, IamError } from '../api/errors.ts';
import type { IdentityRecord } from '../api/types.ts';
import { MemoryIdentityStore } from '../local/memory-stores.ts';
import type { NormalizedUiamConfig } from './config.ts';
import { UiamClient } from './client.ts';
import { S2STokenManager, UiamHttp } from './http.ts';
import { UiamIamService } from './service.ts';

async function expectIam(p: Promise<unknown>, code: number): Promise<void> {
  let err: unknown;
  try {
    await p;
  } catch (e) {
    err = e;
  }
  expect(err, `expect IamError ${code}`).toBeInstanceOf(IamError);
  expect((err as IamError).code).toBe(code);
}

const NOW = new Date('2026-10-12T00:00:00.000Z');

describe('UiamIamService——管理面（注册/密码/目录/501 矩阵）', () => {
  let url = '';
  const state = { batchStatus: 'CREATED', batchFail: false, resetCalls: [] as string[] };
  const hits: { path: string; body: string }[] = [];
  const srv = nodeHttp.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const path = (req.url ?? '').split('?')[0]!;
      hits.push({ path, body });
      const json = (payload: unknown, status = 200) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload));
      };
      if (path === '/oidc/token') {
        json({ access_token: 'mt-1', expires_in: 3600 });
      } else if (path === '/admv1/users/batch') {
        if (state.batchFail) {
          json({ message: 'push down' }, 500);
          return;
        }
        json({
          total: 1, created: 1, existed: 0, failed: 0,
          items: [{ external_id: 'e', username: 'newbie', status: state.batchStatus, membership_id: 'm-9', message: '' }],
        });
      } else if (path === '/admv1/users') {
        json({ data: [{ id: 'u-admin-1' }] });
      } else if (/^\/admv1\/users\/.+\/reset-password$/.test(path)) {
        state.resetCalls.push(`${req.url}:${req.headers.authorization}:${body}`);
        json({});
      } else {
        json({ message: 'no route' }, 404);
      }
    });
  });

  let dir: MemoryIdentityStore;
  let svc: UiamIamService;

  beforeAll(async () => {
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise<void>((done) => srv.close(() => done()));
  });

  function fresh(): UiamIamService {
    dir = new MemoryIdentityStore(() => NOW);
    const norm: NormalizedUiamConfig = {
      baseUrl: url,
      tenantCode: 't1',
      clientId: 'svc',
      clientSecret: 'sec',
      jwksAppId: 'svc',
      jwksUrl: `${url}/oauth2/jwks.json?appId=svc`,
      permissionsCacheTtlMs: 300_000,
      timeoutMs: 10_000,
      insecureSkipTenantCheck: false,
      audience: '',
      issuer: '',
      resolvePermissionsOnVerify: true,
    };
    const http = new UiamHttp(norm);
    return (svc = new UiamIamService(norm, dir, {
      client: new UiamClient(norm, http, new S2STokenManager(http)),
      verifier: { verify: () => Promise.reject(ERR_NOT_FOUND) } as never,
      now: () => NOW,
      log: () => {},
    }));
  }

  function seed(identifier: string, attrs: Record<string, unknown> = {}): Promise<IdentityRecord> {
    return dir.getByIdentifier(identifier).catch(async (e: unknown) => {
      if ((e as IamError).code !== 404) {
        throw e;
      }
      const rec: IdentityRecord = {
        id: crypto.randomUUID(),
        identifier,
        displayName: identifier,
        email: '',
        phone: '',
        avatar: '',
        status: 'normal',
        attributes: attrs,
        passwordHash: '',
      };
      await dir.create(rec);
      return rec;
    });
  }

  it('register 成功：先写影子目录，推送后回填 uiam_user_id', async () => {
    const s = fresh();
    const identity = await s.register({ identifier: 'newbie', password: 'pw123', displayName: '新人' });
    expect(identity.identifier).toBe('newbie');
    expect(identity.status).toBe('normal');
    const rec = await dir.getByIdentifier('newbie');
    expect(rec.attributes?.uiam_user_id).toBe('m-9');
  });

  it('register 推送失败不阻断：本地投影已写，无 uiam_user_id（下次同步自愈）', async () => {
    const s = fresh();
    state.batchFail = true;
    try {
      const identity = await s.register({ identifier: 'newbie', password: 'pw123' });
      expect(identity.identifier).toBe('newbie');
      const rec = await dir.getByIdentifier('newbie');
      expect(rec.attributes?.uiam_user_id).toBeUndefined();
    } finally {
      state.batchFail = false;
    }
  });

  it('register 冲突收敛：既有行未关联远端服务 → 重推并入返回既有身份；已关联 → 真 409', async () => {
    const s = fresh();
    const orphan = await seed('legacy', { nickname: '历史' });
    const converged = await s.register({ identifier: 'legacy', password: 'pw123' });
    expect(converged.id).toBe(orphan.id);
    expect((await dir.getByIdentifier('legacy')).attributes?.uiam_user_id).toBe('m-9');

    const linked = await seed('taken', { uiam_user_id: 'm-old' });
    void linked;
    await expectIam(s.register({ identifier: 'taken', password: 'pw123' }), 409);
  });

  it('register 空参 400', async () => {
    const s = fresh();
    await expectIam(s.register({ identifier: '', password: 'pw' }), 400);
    await expectIam(s.register({ identifier: 'x', password: '' }), 400);
  });

  it('目录查询直通影子：count/get/getByIdentifier/listByIds/未命中 404', async () => {
    const s = fresh();
    await seed('u1');
    await seed('u2');
    expect(await s.count()).toBe(2);
    const byId = await s.getByIdentifier('u1');
    expect((await s.get(byId.id)).identifier).toBe('u1');
    const list = await s.listByIds([byId.id, (await dir.getByIdentifier('u2')).id]);
    expect(list).toHaveLength(2);
    await expectIam(s.get('nope'), 404);
  });

  it('updateProfile：局部字段 + attributes 浅合并；空载荷退化为读', async () => {
    const s = fresh();
    await seed('u1', { team: 'a', uiam_user_id: 'm-1' });
    const byId = await dir.getByIdentifier('u1');
    const updated = await s.updateProfile(byId.id, { displayName: '改名', attributes: { team: 'b' } });
    expect(updated.displayName).toBe('改名');
    expect(updated.attributes).toMatchObject({ team: 'b', uiam_user_id: 'm-1' });
    const noop = await s.updateProfile(byId.id, {});
    expect(noop.identifier).toBe('u1');
  });

  it('changePassword：旧密登录校验失败 401 透传；成功走管理面重置', async () => {
    const s = fresh();
    await seed('u1');
    // 旧密校验 = 用旧密登远端（假服务端 404 no route → 503），注入假 client 更直接：
    // 这里以间谍 client 验证调用序
    const byId = await dir.getByIdentifier('u1');
    const calls: string[] = [];
    const spyClient = {
      login: async (id: string, pw: string) => {
        calls.push(`login:${id}:${pw}`);
        throw new IamError(401, 'uiam: bad old password');
      },
      resetPassword: async (uid: string, np: string) => {
        calls.push(`reset:${uid}:${np}`);
      },
      findUserIdByFilter: async () => 'u-admin-1',
    };
    const s2 = new UiamIamService({} as never, dir, { client: spyClient as never, now: () => NOW, log: () => {} });
    await expectIam(s2.changePassword(byId.id, { oldPassword: 'wrong', newPassword: 'np123' }), 401);
    expect(calls).toEqual(['login:u1:wrong']);
  });

  it('resetPassword：影子缓存 uiam_user_id 优先，缺省反查并回写', async () => {
    const s = fresh();
    const noCache = await seed('nocache');
    await s.resetPassword(noCache.id, 'np123');
    // 反查 + 回写
    const rec = await dir.getByIdentifier('nocache');
    expect(rec.attributes?.uiam_user_id).toBe('u-admin-1');
    expect(state.resetCalls.at(-1)).toContain('u-admin-1');
    expect(state.resetCalls.at(-1)).toContain('np123');
    state.resetCalls.length = 0;
    const cached = await seed('cached', { uiam_user_id: 'm-known' });
    await s.resetPassword(cached.id, 'np456');
    expect(state.resetCalls.at(-1)).toContain('m-known');
    expect(state.resetCalls.at(-1)).toContain('np456');
  });

  it('resetPassword 空新密 400', async () => {
    const s = fresh();
    const u = await seed('u1');
    await expectIam(s.resetPassword(u.id, ''), 400);
  });

  it('501 矩阵：exchangeSession/assignRoles/listRoleNames（ensureIdentity 自 0.6.0 起转正，见 ensure-identity.spec）', async () => {
    const s = fresh();
    await expectIam(s.exchangeSession('x'), 501);
    await expectIam(s.assignRoles('x', ['r']), 501);
    await expectIam(s.listRoleNames('x'), 501);
  });
});
