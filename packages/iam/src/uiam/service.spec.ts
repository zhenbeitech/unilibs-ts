import nodeHttp from 'node:http';
import type { AddressInfo } from 'node:net';

import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  IamError,
  IamPendingError,
  PENDING_MFA,
  PENDING_SPACE_SELECTION,
  PENDING_TENANT_SELECTION,
  isIamPendingError,
} from '../api/errors.ts';
import { MemoryIdentityStore } from '../local/memory-stores.ts';
import type { NormalizedUiamConfig } from './config.ts';
import { UiamClient } from './client.ts';
import { S2STokenManager, UiamHttp } from './http.ts';
import { UiamJwtVerifier } from './jwks.ts';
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

const KID = 'svc-kid';
const NOW = new Date('2026-10-12T00:00:00.000Z');

/** 假远端服务端：登录面 + JWKS 面 + 权限面 + 管理面，行为可拨。 */

const PRISTINE_LOGIN = {
  access_token: 'at-1',
  expires_in: 7200,
  user: {
    user_id: 'm-1',
    username: 'zhang',
    nickname: '老张',
    email: 'z@x.io',
    phone: '138',
    avatar: '',
    tenant_code: 't1',
  },
  requires_tenant_selection: false,
  available_tenants: null,
  selection_token: null,
  requires_space_selection: false,
  available_spaces: null,
  requires_mfa: false,
  mfa_token: null,
  refresh_token: 'rt-1',
};
function makePlatform() {
  const state = {
    permissionsFail: false,
    logoutRejects: false,
    loginStatus: 200 as number,
    loginBody: structuredClone(PRISTINE_LOGIN) as Record<string, unknown>,
    permHits: 0,
    batchStatus: 'CREATED',
    batchFail500: false,
  };
  let keyPair: Awaited<ReturnType<typeof generateKeyPair>>;
  let url = '';
  const hits: { method: string; path: string; auth?: string; body: string }[] = [];
  const srv = nodeHttp.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', async () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const path = (req.url ?? '').split('?')[0]!;
      hits.push({ method: req.method ?? '', path, auth: req.headers.authorization, body });
      const json = (payload: unknown, status = 200) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload));
      };
      switch (path) {
        case '/oauth2/jwks.json':
          json({ keys: [{ kid: KID, ...(await exportJWK(keyPair.publicKey)) }] });
          return;
        case '/oidc/token':
          json({ access_token: 'mt-1', expires_in: 3600 });
          return;
        case '/v1/login':
          if (state.loginStatus !== 200) {
            json({ message: 'invalid credentials' }, state.loginStatus);
            return;
          }
          json(state.loginBody);
          return;
        case '/v1/auth/mfa/verify':
          json({ ...state.loginBody, access_token: 'at-mfa' });
          return;
        case '/v1/login/select-tenant':
          json({ ...state.loginBody, access_token: 'at-tenant' });
          return;
        case '/v1/logout':
          if (state.logoutRejects) {
            json({ message: 'already revoked' }, 401);
            return;
          }
          json({});
          return;
        case '/v1/user/permissions': {
          state.permHits += 1;
          if (state.permissionsFail) {
            json({ message: 'downstream down' }, 500);
            return;
          }
          json([{ code: 'doc:read' }, { code: 'doc:write' }]);
          return;
        }
        case '/admv1/users/batch':
          if (state.batchFail500) {
            json({ message: 'boom' }, 500);
            return;
          }
          json({
            total: 1, created: 1, existed: 0, failed: 0,
            items: [{ external_id: 'e', username: 'zhang', status: state.batchStatus, membership_id: 'm-9', message: '' }],
          });
          return;
        default:
          json({ message: 'no route' }, 404);
      }
    });
  });
  return {
    state,
    hits,
    async start(): Promise<void> {
      keyPair = await generateKeyPair('RS256');
      await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
      url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    },
    async close(): Promise<void> {
      await new Promise<void>((done) => srv.close(() => done()));
    },
    url(): string {
      return url;
    },
    async signToken(claims: Record<string, unknown>): Promise<string> {
      return new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: KID }).sign(keyPair.privateKey);
    },
  };
}

describe('UiamIamService——登录/pending/影子/会话', () => {
  const platform = makePlatform();
  let svc: UiamIamService;
  let dir: MemoryIdentityStore;

  beforeAll(async () => {
    await platform.start();
  });
  afterAll(async () => {
    await platform.close();
  });

  function fresh(): UiamIamService {
    dir = new MemoryIdentityStore(() => NOW);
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
    const http = new UiamHttp(norm);
    svc = new UiamIamService(norm, dir, {
      client: new UiamClient(norm, http, new S2STokenManager(http)),
      verifier: new UiamJwtVerifier(norm.jwksUrl),
      now: () => NOW,
      log: () => {},
    });
    return svc;
  }

  it('login 成功：影子行自动补建（含 uiam_user_id），会话 token/expiresAt/principal 就位', async () => {
    const s = fresh();
    const session = await s.login({ identifier: 'zhang', password: 'pw' });
    expect(session.token).toBe('at-1');
    expect(session.expiresAt).toBe(new Date(NOW.getTime() + 7200_000).toISOString());
    expect(session.principal.identifier).toBe('zhang');
    expect(session.principal.displayName).toBe('老张');
    expect(session.principal.permissionCodes).toEqual([]);
    const rec = await dir.getByIdentifier('zhang');
    expect(rec.attributes?.uiam_user_id).toBe('m-1');
  });

  it('login pending 双态：IamPendingError 承载 selectionToken/availableTenants 与 mfaToken', async () => {
    const s = fresh();
    platform.state.loginBody = {
      ...platform.state.loginBody,
      access_token: '',
      requires_tenant_selection: true,
      selection_token: 'stk-1',
      available_tenants: [{ id: 't1', code: 't1', name: '租户一', logo: null }],
      user: null,
    };
    let err: unknown;
    try {
      await s.login({ identifier: 'zhang', password: 'pw' });
    } catch (e) {
      err = e;
    }
    expect(isIamPendingError(err)).toBe(true);
    const pending = err as IamPendingError;
    expect(pending.code).toBe(409);
    expect(pending.kind).toBe(PENDING_TENANT_SELECTION);
    expect(pending.selectionToken).toBe('stk-1');
    expect(pending.availableTenants[0]).toMatchObject({ id: 't1', code: 't1', name: '租户一' });

    platform.state.loginBody = {
      ...platform.state.loginBody,
      requires_tenant_selection: false,
      requires_mfa: true,
      mfa_token: 'mtk-1',
    };
    try {
      await s.login({ identifier: 'zhang', password: 'pw' });
      throw new Error('should have thrown');
    } catch (e) {
      err = e;
    }
    expect(isIamPendingError(err)).toBe(true);
    const mfa = err as IamPendingError;
    expect(mfa.code).toBe(401);
    expect(mfa.kind).toBe(PENDING_MFA);
    expect(mfa.mfaToken).toBe('mtk-1');
    platform.state.loginBody = structuredClone(PRISTINE_LOGIN);
  });

  it('login 空 identifier → 400；坏凭证上游 401 透传', async () => {
    const s = fresh();
    await expectIam(s.login({ identifier: '', password: 'pw' }), 400);
    platform.state.loginStatus = 401;
    await expectIam(s.login({ identifier: 'zhang', password: 'wrong' }), 401);
    platform.state.loginStatus = 200;
  });

  it('verifyMfa 成功建会话（身份标识取平台用户名优先）；空参 400', async () => {
    const s = fresh();
    await expectIam(s.verifyMfa('', '123'), 400);
    await expectIam(s.verifyMfa('mtk', ''), 400);
    const session = await s.verifyMfa('mtk', '123456');
    expect(session.token).toBe('at-mfa');
    expect(session.principal.identifier).toBe('zhang');
    expect((await dir.getByIdentifier('zhang')).attributes?.uiam_user_id).toBe('m-1');
  });

  it('selectTenant 免密路径成功；tenantCode 缺失 400；免密与重登皆缺 400', async () => {
    const s = fresh();
    const session = await s.selectTenant({
      identifier: 'zhang',
      password: '',
      tenantCode: 't2',
      selectionToken: 'stk-1',
    });
    expect(session.token).toBe('at-tenant');
    await expectIam(
      s.selectTenant({ identifier: 'zhang', password: 'pw', tenantCode: '' }),
      400,
    );
    await expectIam(
      s.selectTenant({ identifier: '', password: '', tenantCode: 't2', selectionToken: '' }),
      400,
    );
  });

  it('0.4.1：登录会话透传 refreshToken/tenantCode/spaceId（uiam 消费面）', async () => {
    const s = fresh();
    const session = await s.login({ identifier: 'zhang', password: 'pw' });
    expect(session.refreshToken).toBe('rt-1');
    expect(session.principal.tenantCode).toBe('t1');
    expect(session.principal.attributes?.uiam_space_id).toBeUndefined(); // wire 无 space_id 时不覆盖
    platform.state.loginBody = {
      ...structuredClone(PRISTINE_LOGIN),
      user: { ...PRISTINE_LOGIN.user, space_id: 'sp-1' },
    };
    const withSpace = await s.login({ identifier: 'zhang', password: 'pw' });
    expect(withSpace.principal.attributes?.uiam_space_id).toBe('sp-1');
    platform.state.loginBody = structuredClone(PRISTINE_LOGIN);
  });

  it('0.4.1：空间选择中间态 → IamPendingError(space_selection_required) 带 availableSpaces', async () => {
    const s = fresh();
    platform.state.loginBody = {
      ...structuredClone(PRISTINE_LOGIN),
      access_token: '',
      requires_space_selection: true,
      available_spaces: [{ id: 'sp1', code: 'sp1', name: '空间一', tenant_id: 't1' }],
      user: null,
    };
    let err: unknown;
    try {
      await s.login({ identifier: 'zhang', password: 'pw' });
    } catch (e) {
      err = e;
    }
    expect(isIamPendingError(err)).toBe(true);
    const pending = err as IamPendingError;
    expect(pending.kind).toBe(PENDING_SPACE_SELECTION);
    expect(pending.code).toBe(409);
    expect(pending.availableSpaces[0]).toMatchObject({ id: 'sp1', code: 'sp1', name: '空间一', tenantId: 't1' });
    platform.state.loginBody = structuredClone(PRISTINE_LOGIN);
  });

  it('0.4.2：selectTenant/verifyMfa 的中间态门与 login 同口径（select 后选空间 / MFA 后选租户）', async () => {
    const s = fresh();
    // select-tenant 响应要求选空间
    platform.state.loginBody = {
      ...structuredClone(PRISTINE_LOGIN),
      access_token: '',
      requires_space_selection: true,
      available_spaces: [{ id: 'sp1', code: 'sp1', name: '空间一', tenant_id: 't1' }],
      user: null,
    };
    let err: unknown;
    try {
      await s.selectTenant({ identifier: 'zhang', password: 'pw', tenantCode: 't2' });
    } catch (e) {
      err = e;
    }
    expect(isIamPendingError(err)).toBe(true);
    expect((err as IamPendingError).kind).toBe(PENDING_SPACE_SELECTION);

    // mfa verify 响应要求选租户
    platform.state.loginBody = {
      ...structuredClone(PRISTINE_LOGIN),
      access_token: '',
      requires_tenant_selection: true,
      selection_token: 'stk-9',
      available_tenants: [{ id: 't1', code: 't1', name: '租户一', logo: null }],
      user: null,
    };
    let err2: unknown;
    try {
      await s.verifyMfa('mtk', '123');
    } catch (e) {
      err2 = e;
    }
    expect(isIamPendingError(err2)).toBe(true);
    expect((err2 as IamPendingError).kind).toBe(PENDING_TENANT_SELECTION);
    expect((err2 as IamPendingError).selectionToken).toBe('stk-9');
    platform.state.loginBody = structuredClone(PRISTINE_LOGIN);
  });

  it('logout 幂等：上游 401 视同成功', async () => {
    const s = fresh();
    await expect(s.logout('at-1')).resolves.toBeUndefined();
    platform.state.logoutRejects = true;
    await expect(s.logout('at-1')).resolves.toBeUndefined();
    platform.state.logoutRejects = false;
  });
});

describe('UiamIamService——verify（JWKS/租户归属/机器分支/权限 fail-closed）', () => {
  const platform = makePlatform();
  let dir: MemoryIdentityStore;
  let svc: UiamIamService;

  beforeAll(async () => {
    await platform.start();
  });
  afterAll(async () => {
    await platform.close();
  });

  function fresh(over: Partial<NormalizedUiamConfig> = {}): UiamIamService {
    dir = new MemoryIdentityStore(() => NOW);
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
      ...over,
    };
    const http = new UiamHttp(norm);
    svc = new UiamIamService(norm, dir, {
      client: new UiamClient(norm, http, new S2STokenManager(http)),
      verifier: new UiamJwtVerifier(norm.jwksUrl),
      now: () => NOW,
      log: () => {},
    });
    return svc;
  }

  function userClaims(over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      sub: 'zhang',
      user_id: 'm-1',
      phone: '138',
      email: 'z@x.io',
      tenant_code: 't1',
      jti: 'sess-1',
      exp: Math.floor(Date.now() / 1000) + 600,
      ...over,
    };
  }

  it('用户令牌：影子定位、claims permissions 优先、tier tenant→enterprise、sessionId=jti', async () => {
    const s = fresh();
    const token = await platform.signToken(userClaims({ permissions: ['a:read', { code: 'b:write' }] }));
    const principal = await s.verify(token);
    expect(principal.identifier).toBe('zhang'); // sub（平台用户名）域
    expect(principal.permissionCodes).toEqual(['a:read', 'b:write']);
    expect(principal.tier).toBe('enterprise');
    expect(principal.sessionId).toBe('sess-1');
    expect(principal.tenantCode).toBe('t1');
    expect(principal.principalType).toBe('');
    expect(principal.dataScope).toBe('');
    expect((await dir.getByIdentifier('zhang')).attributes?.uiam_user_id).toBe('m-1');
  });

  it('0.4.4：verify 身份标识 sub 优先（平台用户名＝影子行 identifier 域），phone 仅兜底', async () => {
    const s = fresh();
    const token = await platform.signToken(userClaims({ sub: 'zhang', phone: '138' }));
    const principal = await s.verify(token);
    expect(principal.identifier).toBe('zhang');
    // 补建影子的 uiam_user_id 取 membership_id claim（对位远端登录响应 user.user_id 的 membership UUID 域）
    const token2 = await platform.signToken(userClaims({ jti: 'j-mid', sub: 'newbie', membership_id: 'mem-uuid-1', user_id: 'long-77', phone: '' }));
    const principal2 = await s.verify(token2);
    expect(principal2.attributes?.uiam_user_id).toBe('mem-uuid-1');
  });

  it('0.4.4：resolvePermissionsOnVerify=false —— verify 不打权限端点（宿主 guard 路径自管权限）', async () => {
    const s = fresh({ resolvePermissionsOnVerify: false });
    const baseline = platform.state.permHits;
    const token = await platform.signToken(userClaims({ jti: 'j-noperm', sub: 'guard-user' }));
    const principal = await s.verify(token);
    expect(principal.permissionCodes).toEqual([]);
    expect(platform.state.permHits).toBe(baseline); // 增量为 0
  });

  it('0.4.3：verify 用户分支透传平台 tenant uuid（attributes.uiam_tenant_id，宿主租户行解析用）', async () => {
    const s = fresh();
    const token = await platform.signToken(userClaims({ tenant_id: 't-uuid-1' }));
    const principal = await s.verify(token);
    expect(principal.attributes?.uiam_tenant_id).toBe('t-uuid-1');
    // claim 缺失时不写键（空租户上下文由宿主判定）
    const bare = await platform.signToken(userClaims({ jti: 'j-bare', tenant_id: undefined }));
    expect((await s.verify(bare)).attributes?.uiam_tenant_id).toBeUndefined();
  });

  it('无 permissions claim → 查 /v1/user/permissions 并按 token 缓存（第二次不再打端点）；失败 fail-closed 403', async () => {
    const s = fresh();
    const token = await platform.signToken(userClaims());
    const first = await s.verify(token);
    expect(first.permissionCodes).toEqual(['doc:read', 'doc:write']);
    const hitsAfterFirst = platform.state.permHits;
    await s.verify(token);
    expect(platform.state.permHits).toBe(hitsAfterFirst);
    // 缓存键随 token 变：新令牌会重查；此时端点故障 → 403 fail-closed
    platform.state.permissionsFail = true;
    const token2 = await platform.signToken(userClaims({ jti: 'sess-2' }));
    await expectIam(s.verify(token2), 403);
    platform.state.permissionsFail = false;
  });

  it('租户归属 fail-closed：claim 不符 403、claim 缺失 403、显式逃生门放行', async () => {
    const s = fresh();
    const wrong = await platform.signToken(userClaims({ tenant_code: 't2' }));
    await expectIam(s.verify(wrong), 403);
    const missing = await platform.signToken(userClaims({ tenant_code: undefined }));
    await expectIam(s.verify(missing), 403);
    const escape = fresh({ insecureSkipTenantCheck: true, tenantCode: '' });
    const ok = await escape.verify(missing);
    expect(ok.identifier).toBe('zhang');
  });

  it('影子行停用 → 403 强制下线', async () => {
    const s = fresh();
    const token = await platform.signToken(userClaims());
    await s.verify(token);
    const rec = await dir.getByIdentifier('zhang');
    await dir.update(rec.id, { status: 'disabled' });
    await expectIam(s.verify(token), 403);
  });

  it('机器令牌分支：client_id 主体、principalType=machine、tier 缺失空串、permissions 只取 claim', async () => {
    const s = fresh();
    const token = await platform.signToken({
      client_id: 'svc-x',
      sub: 'svc-x',
      jti: 'j-1',
      tenant_code: 't1',
      permissions: ['svc:call'],
      exp: Math.floor(Date.now() / 1000) + 600,
    });
    const principal = await s.verify(token);
    expect(principal.principalType).toBe('machine');
    expect(principal.id).toBe('svc-x');
    expect(principal.identifier).toBe('svc-x');
    expect(principal.tier).toBe('');
    expect(principal.permissionCodes).toEqual(['svc:call']);
    expect((await dir.count())).toBe(0); // 机器令牌不走影子目录
  });

  it('机器令牌显式 tier：system→platform、tenant→enterprise、workspace 无 space_code→空串', async () => {
    const s = fresh();
    for (const [tier, want] of [['system', 'platform'], ['tenant', 'enterprise'], ['workspace', '']] as const) {
      const token = await platform.signToken({
        client_id: 'svc-x',
        sub: 'svc-x',
        tenant_code: 't1',
        tier,
        exp: Math.floor(Date.now() / 1000) + 600,
      });
      expect((await s.verify(token)).tier).toBe(want);
    }
  });

  it('用户令牌 tier 矩阵：system→platform、workspace+space_code→workspace、workspace 无→enterprise、缺失→enterprise', async () => {
    const s = fresh();
    const cases: [Record<string, unknown>, string][] = [
      [{ tier: 'system' }, 'platform'],
      [{ tier: 'workspace', space_code: 'sp1' }, 'workspace'],
      [{ tier: 'workspace' }, 'enterprise'],
      [{}, 'enterprise'],
    ];
    for (const [over, want] of cases) {
      const token = await platform.signToken(userClaims({ ...over, jti: `j-${Math.random()}` }));
      expect((await s.verify(token)).tier).toBe(want);
    }
  });

  it('无效令牌 401；缺身份标识（无 phone 无 sub）401', async () => {
    const s = fresh();
    await expectIam(s.verify('garbage'), 401);
    const noId = await platform.signToken({ tenant_code: 't1', exp: Math.floor(Date.now() / 1000) + 600 });
    await expectIam(s.verify(noId), 401);
  });
});
