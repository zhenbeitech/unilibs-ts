/**
 * uiam 模式 ensureIdentity 测试（0.6.0 信任缝增强）：get-or-create 静默建档，
 * 新建/冲突返回的 attributes 携带 uiam_user_id 与 uiam_membership_id（逐字键名，
 * 宿主 provisioning 回填依赖）；推送失败不阻断建档（本地投影已写，待补推自愈）。
 *
 * 假远端建号响应 membership_id 由收到的 external_id 推导（'mem-' + external_id），
 * 使「external_id 幂等重推 → 回填既有 membership」的收敛语义在测试里真实成立。
 */

import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { IamError } from '../api/errors.ts';
import { STATUS_NORMAL } from '../api/constants.ts';
import { MemoryIdentityStore } from '../local/memory-stores.ts';
import type { NormalizedUiamConfig } from './config.ts';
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

/** 假远端服务端：S2S 令牌面 + 建号批导面（membership_id 随 external_id 推导，可拨故障）。 */
function makePlatform() {
  const state = {
    batchFail500: false,
  };
  let url = '';
  const hits: { method: string; path: string; body: string }[] = [];
  const srv = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const path = (req.url ?? '').split('?')[0]!;
      hits.push({ method: req.method ?? '', path, body });
      const json = (payload: unknown, status = 200) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload));
      };
      switch (path) {
        case '/oidc/token':
          json({ access_token: 'mt-1', expires_in: 3600 });
          return;
        case '/admv1/users/batch': {
          if (state.batchFail500) {
            json({ message: 'boom' }, 500);
            return;
          }
          const parsed = JSON.parse(body) as {
            users?: { external_id?: string; username?: string }[];
          };
          const externalId = parsed.users?.[0]?.external_id ?? '';
          json({
            total: 1, created: 1, existed: 0, failed: 0,
            items: [
              {
                external_id: externalId,
                username: parsed.users?.[0]?.username ?? '',
                status: 'CREATED',
                membership_id: `mem-${externalId}`,
                message: '',
              },
            ],
          });
          return;
        }
        default:
          json({ message: 'no route' }, 404);
      }
    });
  });
  return {
    state,
    hits,
    async start(): Promise<void> {
      await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
      url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    },
    async close(): Promise<void> {
      await new Promise<void>((done) => srv.close(() => done()));
    },
    url(): string {
      return url;
    },
  };
}

describe('UiamIamService——ensureIdentity（0.6.0 信任缝：回传 uiam_membership_id）', () => {
  const platform = makePlatform();
  let dir: MemoryIdentityStore;
  let logs: string[];

  beforeAll(async () => {
    await platform.start();
  });
  afterAll(async () => {
    await platform.close();
  });

  function fresh(): UiamIamService {
    dir = new MemoryIdentityStore(() => NOW);
    logs = [];
    const norm: NormalizedUiamConfig = {
      baseUrl: platform.url(),
      tenantCode: 't1',
      clientId: 'svc',
      clientSecret: 'sec',
      jwksAppId: 'svc',
      jwksUrl: `${platform.url()}/oauth2/jwks.json?appId=svc`,
      permissionsCacheTtlMs: 300_000,
      timeoutMs: 10_000,
      insecureSkipTenantCheck: false,
      audience: '',
      issuer: '',
      resolvePermissionsOnVerify: true,
    };
    return new UiamIamService(norm, dir, { now: () => NOW, log: (m) => logs.push(m) });
  }

  it('新建：影子行建立（空口令摘要）+ 推送建号，返回 attributes 含 uiam_user_id 与 uiam_membership_id（逐字键名）', async () => {
    const s = fresh();
    const identity = await s.ensureIdentity({ identifier: 'extern', displayName: '外部人' });
    const membership = `mem-${identity.id}`;
    // 逐字键名：宿主 provisioning 回填 employees.uiam_subject / tenant_memberships.uiam_membership_id 依赖。
    expect(identity.attributes?.uiam_user_id).toBe(membership);
    expect(identity.attributes?.uiam_membership_id).toBe(membership);
    expect(identity.displayName).toBe('外部人');
    // 本地投影持久化（同键落库）+ 空口令摘要身份。
    const rec = await dir.getByIdentifier('extern');
    expect(rec.attributes?.uiam_membership_id).toBe(membership);
    expect(rec.passwordHash).toBe('');
    // 推送 wire：external_id = 影子行 id（幂等键）。
    const batch = platform.hits.find((h) => h.path === '/admv1/users/batch');
    expect(batch, '应推送 /admv1/users/batch').toBeTruthy();
    const item = (JSON.parse(batch!.body) as { users: { external_id: string; username: string }[] }).users[0]!;
    expect(item.external_id).toBe(identity.id);
    expect(item.username).toBe('extern');
  });

  it('冲突（409 + 既有行）：读已有行重推并入回填既有 id，不重复建行', async () => {
    const s = fresh();
    await dir.create({
      id: 'shadow-existing',
      identifier: 'extern',
      displayName: '',
      email: '',
      phone: '',
      avatar: '',
      status: STATUS_NORMAL,
      attributes: { legacy: 'v' },
      passwordHash: '',
    });
    const identity = await s.ensureIdentity({ identifier: 'extern', displayName: '外部人' });
    const membership = 'mem-shadow-existing';
    expect(identity.id).toBe('shadow-existing');
    // 并入回填：既有键保留 + uiam ids 双键就位（membership 与既有 external_id 收敛同源）。
    expect(identity.attributes?.legacy).toBe('v');
    expect(identity.attributes?.uiam_user_id).toBe(membership);
    expect(identity.attributes?.uiam_membership_id).toBe(membership);
    // 命中仅回填空缺：既有空 displayName 由请求值补齐。
    expect(identity.displayName).toBe('外部人');
    expect(await dir.count()).toBe(1);
    const rec = await dir.getByIdentifier('extern');
    expect(rec.attributes?.uiam_membership_id).toBe(membership);
    expect(rec.displayName).toBe('外部人');
  });

  it('推送失败不阻断建档：本地投影已写、无 uiam ids（待补推自愈）、告警出口被调', async () => {
    const s = fresh();
    platform.state.batchFail500 = true;
    const identity = await s.ensureIdentity({ identifier: 'extern', displayName: '外部人' });
    expect(identity.identifier).toBe('extern');
    expect(identity.attributes?.uiam_user_id).toBeUndefined();
    expect(identity.attributes?.uiam_membership_id).toBeUndefined();
    expect(await dir.count()).toBe(1); // 本地投影已写，绝不向上抛
    expect(logs.length).toBeGreaterThan(0); // 告警出口
    platform.state.batchFail500 = false;
  });

  it('空 identifier → 400（与 local 引擎同口径）', async () => {
    const s = fresh();
    await expectIam(s.ensureIdentity({ identifier: '' }), 400);
  });
});
