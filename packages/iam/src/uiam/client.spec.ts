import nodeHttp, { type IncomingHttpHeaders, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, describe, expect, expectTypeOf, it } from 'vitest';

import { IamError } from '../api/errors.ts';
import { normalizeUiamConfig } from './config.ts';
import { S2STokenManager, UiamHttp } from './http.ts';
import { UiamClient } from './client.ts';
import type { OutboundRemediationPayload } from './client.ts';

async function expectIam(p: Promise<unknown>, code: number): Promise<void> {
  let err: unknown;
  try {
    await p;
  } catch (e) {
    err = e;
  }
  expect(err).toBeInstanceOf(IamError);
  expect((err as IamError).code).toBe(code);
}

/** 登录类响应 wire（snake_case，对位远端登录响应）。 */
const LOGIN_WIRE = {
  access_token: 'at-1',
  token_type: 'Bearer',
  expires_in: 7200,
  refresh_token: 'rt-1',
  user: {
    user_id: 'm-1',
    username: 'zhang',
    nickname: '老张',
    email: 'z@x.io',
    phone: '13800000000',
    avatar: 'a.png',
    tenant_code: 't1',
  },
  requires_tenant_selection: false,
  available_tenants: null,
  selection_token: null,
  requires_space_selection: false,
  available_spaces: null,
  requires_mfa: false,
  mfa_token: null,
};

describe('UiamClient（wire 契约对位 Go kit 同类实现，snake_case ↔ camelCase）', () => {
  let srv: Server;
  let url: string;
  const hits: { method: string; path: string; auth?: string; tenantHeader?: string; body: Record<string, unknown> | URLSearchParams | null }[] = [];

  beforeAll(async () => {
    srv = nodeHttp.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let body: Record<string, unknown> | URLSearchParams | null = null;
        if (raw) {
          try {
            body = JSON.parse(raw) as Record<string, unknown>;
          } catch {
            body = new URLSearchParams(raw);
          }
        }
        hits.push({
          method: req.method ?? '',
          path: (req.url ?? '').split('?')[0]!,
          auth: req.headers.authorization,
          tenantHeader: String(req.headers['x-tenant-code'] ?? ''),
          body,
        });
        const path = (req.url ?? '').split('?')[0];
        const search = new URL(req.url ?? '/', 'http://x').searchParams;
        const bearer = req.headers.authorization ?? '';
        const json = (payload: unknown, status = 200) => {
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(payload));
        };
        if (path === '/oidc/token') {
          json({ access_token: 'mt-1', expires_in: 3600 });
        } else if (path === '/v1/login') {
          json(LOGIN_WIRE);
        } else if (path === '/v1/auth/mfa/verify') {
          json({ ...LOGIN_WIRE, access_token: 'at-mfa' });
        } else if (path === '/v1/login/select-tenant') {
          json({ ...LOGIN_WIRE, access_token: 'at-tenant' });
        } else if (path === '/v1/logout') {
          json({});
        } else if (path === '/v1/user/permissions') {
          if (bearer === 'Bearer wrapped') {
            json({ data: [{ code: 'item:list' }] });
            return;
          }
          if (!bearer.includes('at-1')) {
            json({ message: 'unauthorized' }, 401);
            return;
          }
          json([
            { id: 'p1', code: 'doc:read', name: '读' },
            { id: 'p2', code: '', name: '空码' },
          ]);
        } else if (path === '/admv1/users/batch') {
          if (!bearer.includes('mt-1')) {
            json({ message: 'machine only' }, 401);
            return;
          }
          json({ total: 1, created: 1, existed: 0, failed: 0, items: [{ external_id: 'e1', username: 'zhang', status: 'CREATED', membership_id: 'm-9', message: '' }] });
        } else if (path === '/admv1/users') {
          if (!bearer.includes('mt-1')) {
            json({ message: 'machine only' }, 401);
            return;
          }
          const filter = search.get('filter') ?? '';
          json(filter === 'external_id==known' ? { data: [{ id: 'u-1' }] } : { data: [] });
        } else if (path === '/admv1/users/u-1/reset-password') {
          if (!bearer.includes('mt-1')) {
            json({ message: 'machine only' }, 401);
            return;
          }
          json({});
        } else if (path === '/admv1/agents' && req.method === 'POST') {
          if (!bearer.includes('mt-1')) {
            json({ message: 'machine only' }, 401);
            return;
          }
          const reqBody = (body ?? {}) as Record<string, unknown>;
          const isIdempotentReplay = reqBody.external_agent_id === 'ext-existing';
          json({
            agent: {
              id: 'ag-uuid-1',
              agent_code: reqBody.agent_code ?? 'sales-bot',
              display_name: reqBody.display_name ?? '销售助手',
              description: reqBody.description ?? '',
              lifecycle_status: 'ACTIVE',
              application_id: 'app-uuid-1',
              allow_delegation: true,
              max_delegation_depth: 2,
              external_agent: reqBody.external_agent_id ? { system: reqBody.external_agent_system ?? 'example', id: reqBody.external_agent_id } : null,
              aic: null,
              template: { uuid: 'tpl-1', code: 'customer-service', name: '客服', version: '1.0.0' },
              tenant_id: 'tenant-uuid-1',
            },
            client_id: 'agent-sales-bot',
            client_secret: isIdempotentReplay ? null : 'sec-once',
          });
        } else if (path === '/admv1/agents' && req.method === 'GET') {
          if (!bearer.includes('mt-1')) {
            json({ message: 'machine only' }, 401);
            return;
          }
          const filter = search.get('filter') ?? '';
          json(
            filter === 'external_agent_system==example;external_agent_id==ext-1'
              ? { data: [{ id: 'ag-uuid-1', agent_code: 'sales-bot', lifecycle_status: 'ACTIVE' }] }
              : { data: [] },
          );
        } else if (path === '/admv1/agents/ag-uuid-1' && req.method === 'GET') {
          json({ id: 'ag-uuid-1', agent_code: 'sales-bot', lifecycle_status: 'ACTIVE' });
        } else if (path === '/admv1/agents/ag-uuid-1/suspend') {
          json({ id: 'ag-uuid-1', agent_code: 'sales-bot', lifecycle_status: 'SUSPENDED' });
        } else if (path === '/admv1/agents/ag-uuid-1/activate') {
          json({ id: 'ag-uuid-1', agent_code: 'sales-bot', lifecycle_status: 'ACTIVE' });
        } else if (path === '/admv1/agents/ag-uuid-1/retire') {
          json({ id: 'ag-uuid-1', agent_code: 'sales-bot', lifecycle_status: 'RETIRED' });
        } else if (path === '/admv1/agents/ag-uuid-1/rotate-credentials') {
          json({ client_id: 'agent-sales-bot', client_secret: 'sec-new', secret_exposed_at: '2026-12-02T00:00:00Z' });
        } else if (path === '/v1/agents/outbound/authorize' && req.method === 'POST') {
          const auth = req.headers.authorization;
          if (auth === 'Bearer agent-non-broker') {
            json({
              decision: 'CONSENT_REQUIRED',
              decision_id: 'dec-consent-1',
              reason: 'GRANT_MISSING_OR_EXPIRED',
              tool_name: 'send_feishu_msg',
              provider_code: 'feishu',
              credential: null,
              consent: {
                authorize_url: 'https://open.feishu.cn/authen/v1/authorize?state=st-1',
                provider_code: 'feishu',
                required_scopes: ['im:message'],
                expires_in: 600,
              },
            });
          } else {
            json({
              decision: 'ALLOW',
              decision_id: 'dec-allow-1',
              reason: null,
              obligations: { audit_level: 'HIGH' },
              tool_name: 'send_feishu_msg',
              provider_code: 'feishu',
              credential: {
                access_token: 'ext-tok-123',
                token_type: 'Bearer',
                expires_at: '2026-12-04T23:00:00Z',
                scopes: ['im:message'],
              },
              consent: null,
              remediation: { type: 'APPROVAL_REQUIRED', approval_id: 'apr-1', provider_code: 'feishu' },
            });
          }
        } else if (path === '/v1/user/outbound-grants/feishu/authorize' && req.method === 'POST') {
          json({
            authorize_url: 'https://open.feishu.cn/authen/v1/authorize?state=st-2',
            state: 'st-2',
            expires_in: 600,
          });
        } else if (path === '/v1/user/outbound-grants/callback' && req.method === 'POST') {
          json({
            id: 'grant-uuid-1',
            provider_code: 'feishu',
            provider_display_name: '飞书',
            membership_uuid: 'mem-uuid-1',
            agent_uuid: 'ag-uuid-1',
            token_type: 'Bearer',
            granted_scopes: ['im:message'],
            expires_at: '2026-12-04T23:00:00Z',
            external_account_id: 'ou_123',
            status: 'ACTIVE',
            last_refreshed_at: null,
            last_used_at: null,
            created_at: '2026-12-04T21:00:00Z',
          });
        } else if (path === '/v1/user/outbound-grants' && req.method === 'GET') {
          json({
            data: [
              {
                id: 'grant-uuid-1',
                provider_code: 'feishu',
                provider_display_name: '飞书',
                membership_uuid: 'mem-uuid-1',
                agent_uuid: null,
                token_type: 'Bearer',
                granted_scopes: ['im:message'],
                status: 'ACTIVE',
              },
            ],
          });
        } else if (path === '/v1/user/outbound-grants/grant-uuid-1' && req.method === 'DELETE') {
          json({ revoked: true });
        } else if (path === '/v1/tool-providers/example-crm/manifest' && req.method === 'PUT') {
          json({
            provider_uuid: '0198c5e7-1234-7abc-9def-0123456789ab',
            tools_created: 3,
            tools_updated: 1,
            tools_marked_stale: 2,
            permissions_synced: 4,
            manifest_hash: 'utis-sha256:6a9f2c',
          });
        } else if (path === '/v1/tool-providers/discover' && req.method === 'GET') {
          json({
            data: [
              {
                code: 'example-crm',
                display_name: 'ExampleCRM',
                provider_type: 'native_dual_mode',
                resource_indicator: 'example-crm',
                mcp_endpoint: 'https://crm.example.com/mcp',
                rest_base_url: 'https://crm.example.com/api',
                tool_count: 6,
              },
            ],
          });
        } else {
          json({ message: 'no route' }, 404);
        }
      });
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise<void>((done) => srv.close(() => done()));
  });

  function client(): UiamClient {
    const norm = normalizeUiamConfig({
      baseUrl: url,
      tenantCode: 't1',
      clientId: 'svc',
      clientSecret: 'sec',
    });
    const http = new UiamHttp(norm);
    return new UiamClient(norm, http, new S2STokenManager(http));
  }

  it('login：POST /v1/login，载荷 identifier/password，响应逐键 snake→camel', async () => {
    const out = await client().login('zhang', 'pw');
    expect(out).toEqual({
      accessToken: 'at-1',
      refreshToken: 'rt-1',
      expiresIn: 7200,
      user: {
        userId: 'm-1',
        username: 'zhang',
        nickname: '老张',
        email: 'z@x.io',
        phone: '13800000000',
        avatar: 'a.png',
        tenantCode: 't1',
        spaceId: '',
      },
      requiresTenantSelection: false,
      selectionToken: '',
      availableTenants: [],
      requiresMfa: false,
      mfaToken: '',
      requiresSpaceSelection: false,
      availableSpaces: [],
    });
    const hit = hits.at(-1)!;
    expect(hit.method).toBe('POST');
    expect(hit.body).toEqual({ identifier: 'zhang', password: 'pw' });
    expect(hit.tenantHeader).toBe('t1');
  });

  it('login：pending 双态字段映射（requires_mfa/mfa_token 与 requires_tenant_selection/selection_token/available_tenants）', async () => {
    const norm = normalizeUiamConfig({ baseUrl: url, tenantCode: 't1' });
    const http = new UiamHttp(norm);
    const wire = {
      ...LOGIN_WIRE,
      access_token: '',
      requires_mfa: true,
      mfa_token: 'mtk',
      user: null,
    };
    let call = 0;
    const stub = new UiamHttp(
      norm,
      async () =>
        new Response(
          JSON.stringify(
            call++ === 0
              ? wire
              : {
                  ...LOGIN_WIRE,
                  requires_tenant_selection: true,
                  selection_token: 'stk',
                  available_tenants: [{ id: 't1', code: 't1', name: '租户一', logo: null }],
                  user: null,
                },
          ),
          { status: 200 },
        ),
    );
    const c = new UiamClient(norm, stub, new S2STokenManager(stub));
    const mfa = await c.login('zhang', 'pw');
    expect(mfa.requiresMfa).toBe(true);
    expect(mfa.mfaToken).toBe('mtk');
    const tenant = await c.login('zhang', 'pw');
    expect(tenant.requiresTenantSelection).toBe(true);
    expect(tenant.selectionToken).toBe('stk');
    expect(tenant.availableTenants).toEqual([{ id: 't1', code: 't1', name: '租户一', logo: '' }]);
  });

  it('selectTenant：空串键不上 wire（对位 Kotlin null 分流——空 selection_token 会把重登路径误路由到免密分支）', async () => {
    const c = client();
    await c.selectTenant({ identifier: 'zhang', password: 'pw', tenantCode: 't2' });
    const body = hits.at(-1)!.body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['identifier', 'password', 'tenant_code']);
    expect('selection_token' in body).toBe(false);
    expect('space_code' in body).toBe(false);
  });

  it('verifyMfa：POST /v1/auth/mfa/verify，载荷 mfa_token/code', async () => {
    const out = await client().verifyMfa('mtk', '123456');
    expect(out.accessToken).toBe('at-mfa');
    expect(hits.at(-1)!.body).toEqual({ mfa_token: 'mtk', code: '123456' });
  });

  it('selectTenant：POST /v1/login/select-tenant，载荷五字段 snake', async () => {
    const out = await client().selectTenant({
      identifier: 'zhang',
      password: 'pw',
      tenantCode: 't2',
      spaceCode: 'sp1',
      selectionToken: 'stk',
    });
    expect(out.accessToken).toBe('at-tenant');
    expect(hits.at(-1)!.body).toEqual({
      identifier: 'zhang',
      password: 'pw',
      tenant_code: 't2',
      space_code: 'sp1',
      selection_token: 'stk',
    });
  });

  it('logout：POST /v1/logout 带 Bearer', async () => {
    await client().logout('at-1');
    const hit = hits.at(-1)!;
    expect(hit.method).toBe('POST');
    expect(hit.auth).toBe('Bearer at-1');
  });

  it('isolates two bearer tokens and accepts both SDK and legacy permission responses', async () => {
    const adapter = client();
    expect(await Promise.all([adapter.permissions('wrapped'), adapter.permissions('at-1')])).toEqual([['item:list'], ['doc:read']]);
  });

  it('permissions：GET /v1/user/permissions 提取 code（空码剔除）', async () => {
    const codes = await client().permissions('at-1');
    expect(codes).toEqual(['doc:read']);
    expect(hits.at(-1)!.auth).toBe('Bearer at-1');
  });

  it('batchImportUser：S2S 机器令牌 + member_type=EXTERNAL，返回 membership_id', async () => {
    const mid = await client().batchImportUser({
      username: 'zhang',
      externalId: 'e1',
      displayName: '老张',
      email: 'z@x.io',
      phone: '13800000000',
      password: 'pw',
    });
    expect(mid).toBe('m-9');
    const hit = hits.at(-1)!;
    expect(hit.auth).toBe('Bearer mt-1');
    expect(hit.body).toEqual({
      users: [
        {
          username: 'zhang',
          external_id: 'e1',
          display_name: '老张',
          email: 'z@x.io',
          phone: '13800000000',
          member_type: 'EXTERNAL',
          password: 'pw',
        },
      ],
    });
  });

  it('batchImportUser：逐条 FAILED 归一为 409', async () => {
    const norm = normalizeUiamConfig({ baseUrl: url, tenantCode: 't1', clientId: 'svc', clientSecret: 'sec' });
    const h = new UiamHttp(norm, async (input: Parameters<typeof fetch>[0]) => {
      if (String(input).includes('/oidc/token')) {
        return new Response(JSON.stringify({ access_token: 'mt-1', expires_in: 3600 }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          total: 1,
          created: 0,
          existed: 0,
          failed: 1,
          items: [{ external_id: 'e1', username: 'zhang', status: 'FAILED', membership_id: '', message: '用户名冲突' }],
        }),
        { status: 200 },
      );
    });
    const c = new UiamClient(norm, h, new S2STokenManager(h));
    await expectIam(c.batchImportUser({ username: 'zhang', externalId: 'e1' }), 409);
  });

  it('findUserIdByFilter：filter=external_id==<v> 命中返回 id，空 data → 404', async () => {
    const c = client();
    expect(await c.findUserIdByFilter('known')).toBe('u-1');
    const path = 'admv1/users';
    expect(hits.filter((h) => h.path === `/${path}` && h.method === 'GET')).toHaveLength(1);
    await expectIam(c.findUserIdByFilter('unknown'), 404);
  });

  it('resetPassword：POST /admv1/users/{id}/reset-password 载荷 new_password', async () => {
    await client().resetPassword('u-1', 'newpw');
    const hit = hits.at(-1)!;
    expect(hit.auth).toBe('Bearer mt-1');
    expect(hit.body).toEqual({ new_password: 'newpw' });
  });

  it('2A Agent 管理面：instantiateAgent（含幂等 clientSecret=null）、findAgentByExternalId、生命周期与轮换', async () => {
    const c = client();

    const created = await c.instantiateAgent({
      templateCode: 'customer-service',
      agentCode: 'sales-bot',
      displayName: '销售助手',
      ownerUserUuid: 'mem-uuid-1',
      externalAgentSystem: 'example',
      externalAgentId: 'ext-1',
    });
    expect(created.agent.id).toBe('ag-uuid-1');
    expect(created.agent.allowDelegation).toBe(true);
    expect(created.agent.maxDelegationDepth).toBe(2);
    expect(created.agent.externalAgent).toEqual({ system: 'example', id: 'ext-1' });
    expect(created.clientId).toBe('agent-sales-bot');
    expect(created.clientSecret).toBe('sec-once');

    const createHit = hits.at(-1)!;
    expect(createHit.auth).toBe('Bearer mt-1');
    expect(createHit.body).toEqual({
      template_code: 'customer-service',
      agent_code: 'sales-bot',
      display_name: '销售助手',
      owner_user_uuid: 'mem-uuid-1',
      external_agent_system: 'example',
      external_agent_id: 'ext-1',
    });

    const replayed = await c.instantiateAgent({
      templateCode: 'customer-service',
      ownerUserUuid: 'mem-uuid-1',
      externalAgentSystem: 'example',
      externalAgentId: 'ext-existing',
    });
    expect(replayed.clientSecret).toBeNull();

    const found = await c.findAgentByExternalId('example', 'ext-1');
    expect(found?.id).toBe('ag-uuid-1');
    expect(await c.findAgentByExternalId('example', 'ext-missing')).toBeNull();

    expect((await c.getAgent('ag-uuid-1')).lifecycleStatus).toBe('ACTIVE');
    expect((await c.suspendAgent('ag-uuid-1')).lifecycleStatus).toBe('SUSPENDED');
    expect((await c.activateAgent('ag-uuid-1')).lifecycleStatus).toBe('ACTIVE');
    expect((await c.retireAgent('ag-uuid-1')).lifecycleStatus).toBe('RETIRED');

    const rotated = await c.rotateAgentCredentials('ag-uuid-1');
    expect(rotated).toEqual({
      clientId: 'agent-sales-bot',
      clientSecret: 'sec-new',
      secretExposedAt: '2026-12-02T00:00:00Z',
    });
  });

  it('2B Outbound Auth：authorizeOutboundTool、startOutboundOAuth、completeOutboundOAuth、list/revokeUserOutboundGrant', async () => {
    const c = client();

    // 1. 非 Broker 透传 agent bearer -> 返回 CONSENT_REQUIRED，无明文 credential
    const consentRes = await c.authorizeOutboundTool(
      {
        toolName: 'send_feishu_msg',
        providerCode: 'feishu',
        agentUuid: 'ag-uuid-1',
        subjectMembershipUuid: 'mem-uuid-1',
        requiredScopes: ['im:message'],
        actionArgs: { amount: 100 },
      },
      'agent-non-broker',
    );
    expect(consentRes.decision).toBe('CONSENT_REQUIRED');
    expect(consentRes.credential).toBeNull();
    expect(consentRes.consent).toEqual({
      authorizeUrl: 'https://open.feishu.cn/authen/v1/authorize?state=st-1',
      providerCode: 'feishu',
      requiredScopes: ['im:message'],
      expiresIn: 600,
    });
    expect(hits.at(-1)?.body).toEqual({
      tool_name: 'send_feishu_msg',
      provider_code: 'feishu',
      agent_uuid: 'ag-uuid-1',
      subject_membership_uuid: 'mem-uuid-1',
      required_scopes: ['im:message'],
      action_args: { amount: 100 },
    });

    // 2. Broker 默认 S2S token -> 返回 ALLOW + 明文 credential（mandate/tool risk 扩展字段透传）
    const allowRes = await c.authorizeOutboundTool({
      toolName: 'send_feishu_msg',
      providerCode: 'feishu',
      agentUuid: 'ag-uuid-1',
      subjectMembershipUuid: 'mem-uuid-1',
      mandateToken: 'mnd-1',
      toolRiskLevel: 'write',
    });
    expect(allowRes.decision).toBe('ALLOW');
    expect(allowRes.obligations).toEqual({ audit_level: 'HIGH' });
    expect(allowRes.credential).toEqual({
      accessToken: 'ext-tok-123',
      tokenType: 'Bearer',
      expiresAt: '2026-12-04T23:00:00Z',
      scopes: ['im:message'],
    });
    expect(allowRes.remediation).toEqual({ type: 'APPROVAL_REQUIRED', approvalId: 'apr-1', providerCode: 'feishu' });
    // remediation 消费面必须键级钉死为 camelCase 载荷——conditional-spread
    // 会绕过 excess-property 检查，snake_case 旧型曾让 `.approval_id` 编译通过却取到
    // undefined；此处运行时键集 + 类型层双钉（snake_case 键在类型层直接编译失败）。
    expect(Object.keys(allowRes.remediation!).sort()).toEqual(['approvalId', 'providerCode', 'type']);
    expectTypeOf(allowRes.remediation).toEqualTypeOf<OutboundRemediationPayload | null>();
    expectTypeOf(allowRes.remediation!.approvalId).toEqualTypeOf<string | null | undefined>();
    expectTypeOf(allowRes.remediation!.providerCode).toEqualTypeOf<string | null | undefined>();
    expect(hits.at(-1)?.auth).toBe('Bearer mt-1');
    expect(hits.at(-1)?.body).toEqual({
      tool_name: 'send_feishu_msg',
      provider_code: 'feishu',
      agent_uuid: 'ag-uuid-1',
      subject_membership_uuid: 'mem-uuid-1',
      mandate_token: 'mnd-1',
      tool_risk_level: 'write',
    });

    // 3. 用户 3LO 发起授权与 SPA 回调
    const started = await c.startOutboundOAuth('user-tok-1', 'feishu', {
      agentUuid: 'ag-uuid-1',
      scopes: ['im:message'],
      redirectUri: 'https://app.example.com/cb',
    });
    expect(started).toEqual({
      authorizeUrl: 'https://open.feishu.cn/authen/v1/authorize?state=st-2',
      state: 'st-2',
      expiresIn: 600,
    });
    expect(hits.at(-1)?.auth).toBe('Bearer user-tok-1');
    expect(hits.at(-1)?.body).toEqual({
      agent_uuid: 'ag-uuid-1',
      scopes: ['im:message'],
      redirect_uri: 'https://app.example.com/cb',
    });

    const completed = await c.completeOutboundOAuth('user-tok-1', 'auth-code-1', 'st-2');
    expect(completed.id).toBe('grant-uuid-1');
    expect(completed.providerCode).toBe('feishu');
    expect(completed.grantedScopes).toEqual(['im:message']);
    expect(completed.status).toBe('ACTIVE');

    // 4. 查询与撤销用户 Grant
    const grants = await c.listUserOutboundGrants('user-tok-1');
    expect(grants).toHaveLength(1);
    expect(grants[0]?.id).toBe('grant-uuid-1');

    await c.revokeUserOutboundGrant('user-tok-1', 'grant-uuid-1');
    expect(hits.at(-1)?.method).toBe('DELETE');
    expect(hits.at(-1)?.path).toBe('/v1/user/outbound-grants/grant-uuid-1');
    expect(hits.at(-1)?.auth).toBe('Bearer user-tok-1');
  });

  describe('Tool Provider 目录面（manifest sync / discover，wire snake_case 逐键钉定）', () => {
    const MANIFEST = {
      schema_version: 'utis/1.0',
      provider_type: 'native_dual_mode',
      display_name: 'ExampleCRM',
      resource_indicator: 'example-crm',
      mcp_endpoint: 'https://crm.example.com/mcp',
      rest_base_url: 'https://crm.example.com/api',
      space_code: 'crm',
      permissions: [{ code: 'crm:lead:read', name: '读线索', group: '线索' }],
      tools: [
        {
          name: 'crm_search_leads',
          local_name: 'search_leads',
          display_name: '搜索线索',
          description: '按条件检索线索',
          category: 'crm',
          risk_level: 'read',
          required_permission: 'crm:lead:read',
          data_classification: 'INTERNAL',
          outbound_provider_code: 'example-crm',
          input_schema: { type: 'object' },
          default_obligations: { data_scope: 'SELF' },
        },
      ],
    };

    it('syncToolProviderManifest puts manifest to provider scoped path', async () => {
      const out = await client().syncToolProviderManifest('example-crm', MANIFEST);
      const hit = hits.at(-1)!;
      expect(hit.method).toBe('PUT');
      expect(hit.path).toBe('/v1/tool-providers/example-crm/manifest');
      // body 即 manifest 对象本身（键名逐键 wire snake_case）
      expect(hit.body).toEqual(MANIFEST);
      expect((hit.body as Record<string, unknown>).schema_version).toBe('utis/1.0');
      expect((hit.body as { tools: { outbound_provider_code?: string }[] }).tools[0]?.outbound_provider_code).toBe('example-crm');
      // 默认 S2S 机器令牌（tool_pep M2M 面）
      expect(hit.auth).toBe('Bearer mt-1');
      // 响应 6 键样例逐键断言
      expect(out).toEqual({
        provider_uuid: '0198c5e7-1234-7abc-9def-0123456789ab',
        tools_created: 3,
        tools_updated: 1,
        tools_marked_stale: 2,
        permissions_synced: 4,
        manifest_hash: 'utis-sha256:6a9f2c',
      });
    });

    it('sync uses explicit bearer when provided', async () => {
      await client().syncToolProviderManifest('example-crm', MANIFEST, { bearer: 'pep-token' });
      expect(hits.at(-1)?.auth).toBe('Bearer pep-token');
    });

    it('discoverToolProviders unwraps data envelope', async () => {
      const list = await client().discoverToolProviders();
      expect(list).toHaveLength(1);
      // 响应 data[] 7 键逐键断言
      expect(list[0]).toEqual({
        code: 'example-crm',
        display_name: 'ExampleCRM',
        provider_type: 'native_dual_mode',
        resource_indicator: 'example-crm',
        mcp_endpoint: 'https://crm.example.com/mcp',
        rest_base_url: 'https://crm.example.com/api',
        tool_count: 6,
      });
      // 空 envelope {} → []（显式 bearer 走 stub，绕开 S2S 取令牌）
      const norm = normalizeUiamConfig({ baseUrl: url, tenantCode: 't1' });
      const stub = new UiamHttp(norm, async () => new Response(JSON.stringify({}), { status: 200 }));
      const empty = new UiamClient(norm, stub, new S2STokenManager(stub));
      expect(await empty.discoverToolProviders({ bearer: 'pep-token' })).toEqual([]);
    });
  });
});
