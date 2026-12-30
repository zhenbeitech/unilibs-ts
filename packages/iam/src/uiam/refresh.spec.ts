/**
 * uiam 模式 refresh 测试（0.6.0 契约面）：假远端服务端钉死 wire 契约——
 * POST {baseUrl}/oidc/token 表单 grant_type=refresh_token + client 凭证 +
 * refresh_token，X-Tenant-Code 头，响应 expires_in → expiresAt 映射；
 * 新令牌 principal 经 JWKS verify 全量重建；无效 refresh token 401 透传。
 */

import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { IamError } from '../api/errors.ts';
import { MemoryIdentityStore } from '../local/memory-stores.ts';
import type { NormalizedUiamConfig } from './config.ts';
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

/** 假远端服务端：/oauth2/token refresh 面 + JWKS 面（行为可拨）。 */
function makePlatform() {
  const state = {
    refreshStatus: 200 as number,
    refreshResponse: { access_token: '', refresh_token: 'rt-2', expires_in: 1800 } as Record<string, unknown>,
  };
  let keyPair: Awaited<ReturnType<typeof generateKeyPair>>;
  let url = '';
  const hits: { method: string; path: string; headers: Record<string, string | undefined>; body: string }[] = [];
  const srv = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', async () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const path = (req.url ?? '').split('?')[0]!;
      hits.push({ method: req.method ?? '', path, headers: { ...req.headers } as Record<string, string | undefined>, body });
      const json = (payload: unknown, status = 200) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload));
      };
      switch (path) {
        case '/oauth2/jwks.json':
          json({ keys: [{ kid: KID, ...(await exportJWK(keyPair.publicKey)) }] });
          return;
        case '/oidc/token':
          if (state.refreshStatus !== 200) {
            json({ message: 'invalid_grant' }, state.refreshStatus);
            return;
          }
          json(state.refreshResponse);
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

describe('UiamIamService——refresh（0.6.0 契约面）', () => {
  const platform = makePlatform();
  let dir: MemoryIdentityStore;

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
    // 不注入 client：refresh 走服务自建的 UiamHttp 底座（真实受测路径）。
    return new UiamIamService(norm, dir, {
      verifier: new UiamJwtVerifier(norm.jwksUrl),
      now: () => NOW,
      log: () => {},
    });
  }

  function userClaims(over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      sub: 'zhang',
      tenant_code: 't1',
      membership_id: 'mem-uuid-1',
      jti: 'j-new',
      permissions: ['doc:read'],
      exp: Math.floor(Date.now() / 1000) + 600,
      ...over,
    };
  }

  it('refresh 走 POST /oidc/token：表单 grant_type=refresh_token + client_id/client_secret/refresh_token，X-Tenant-Code 头', async () => {
    const s = fresh();
    platform.state.refreshResponse = {
      access_token: await platform.signToken(userClaims()),
      refresh_token: 'rt-2',
      expires_in: 1800,
    };
    await s.refresh('rt-1');
    const hit = platform.hits.find((h) => h.path === '/oidc/token');
    expect(hit, 'refresh 请求应打到 /oidc/token').toBeTruthy();
    expect(hit!.method).toBe('POST');
    expect(hit!.headers['x-tenant-code']).toBe('t1');
    expect(hit!.headers['content-type']).toContain('application/x-www-form-urlencoded');
    const form = new URLSearchParams(hit!.body);
    expect(form.get('grant_type')).toBe('refresh_token');
    expect(form.get('client_id')).toBe('svc');
    expect(form.get('client_secret')).toBe('sec');
    expect(form.get('refresh_token')).toBe('rt-1');
  });

  it('refresh 响应映射：token=access_token、expiresAt=now+expires_in、refreshToken 透传、principal 由新令牌 verify 重建', async () => {
    const s = fresh();
    const newAccess = await platform.signToken(userClaims({ jti: 'j-new-2' }));
    platform.state.refreshResponse = { access_token: newAccess, refresh_token: 'rt-2', expires_in: 1800 };
    const session = await s.refresh('rt-1');
    expect(session.token).toBe(newAccess);
    expect(session.expiresAt).toBe(new Date(NOW.getTime() + 1800_000).toISOString());
    expect(session.refreshToken).toBe('rt-2');
    expect(session.principal.identifier).toBe('zhang');
    expect(session.principal.tenantCode).toBe('t1');
    expect(session.principal.permissionCodes).toEqual(['doc:read']);
    // principal 重建复用 verify 的影子管线（缺失补建，uiam_user_id 记 membership uuid）。
    expect((await dir.getByIdentifier('zhang')).attributes?.uiam_user_id).toBe('mem-uuid-1');
  });

  it('refresh 无效/过期 refresh token → 上游 401 透传（引导重登）', async () => {
    const s = fresh();
    platform.state.refreshStatus = 401;
    await expectIam(s.refresh('revoked-or-expired'), 401);
    platform.state.refreshStatus = 200;
  });

  it('refresh 未配置 S2S 凭证（clientId/clientSecret）→ 501（能力未装配，不静默降级）', async () => {
    const s = fresh({ clientId: '', clientSecret: '' });
    await expectIam(s.refresh('rt-1'), 501);
  });

  it('refresh 响应缺 access_token → 502（契约破裂归一）', async () => {
    const s = fresh();
    platform.state.refreshResponse = { refresh_token: 'rt-2', expires_in: 1800 };
    await expectIam(s.refresh('rt-1'), 502);
  });
});

it('uses the injected remote client for rotation and verifies the new tenant before accepting a session', async () => {
  const { normalizeUiamConfig } = await import('./config.ts');
  const { UiamClient } = await import('./client.ts');
  const { UiamHttp, S2STokenManager } = await import('./http.ts');
  const config = normalizeUiamConfig({ baseUrl: 'https://example.invalid', tenantCode: 'tenant-a' });
  const http = new UiamHttp(config);
  const client = new UiamClient(config, http, new S2STokenManager(http));
  client.refresh = async (token: string) => ({ accessToken: 'next-' + token, refreshToken: 'rotated', expiresIn: 60 });
  const service = new UiamIamService(config, new MemoryIdentityStore(), {
    client,
    verifier: {
      verify: async (token: string) => ({
        sub: 'svc',
        client_id: 'svc',
        principal_type: 'machine',
        tenant_code: token === 'next-first' ? 'tenant-a' : 'tenant-b',
      }),
    },
  });
  expect(await service.refresh('first')).toMatchObject({ token: 'next-first', refreshToken: 'rotated', principal: { id: 'svc' } });
  await expect(service.refresh('second')).rejects.toMatchObject({ code: 403 });
});
