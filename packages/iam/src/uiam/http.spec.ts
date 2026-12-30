import nodeHttp, { type IncomingHttpHeaders, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { IamError, isIamError } from '../api/errors.ts';
import { normalizeUiamConfig } from './config.ts';
import { S2STokenManager, UiamHttp } from './http.ts';

/** 同款 IamError 断言辅助（对位 engine-kernel.spec 的 expectIam）。 */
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

interface Responder {
  (req: IncomingMessage, body: string): { status: number; body: unknown } | Promise<{ status: number; body: unknown }>;
}

/** 起假远端服务端：记录逐请求（路径/头/体），响应由 responder 决定。 */
function startFake(responder: Responder): Promise<{ url: string; close: () => Promise<void>; hits: { path: string; headers: IncomingHttpHeaders; body: string }[] }> {
  return new Promise((resolve) => {
    const hits: { path: string; headers: IncomingHttpHeaders; body: string }[] = [];
    const srv = nodeHttp.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', async () => {
        const body = Buffer.concat(chunks).toString('utf8');
        hits.push({ path: req.url ?? '/', headers: req.headers, body });
        const { status, body: payload } = await responder(req, body);
        const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(text);
      });
    });
    srv.listen(0, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`,
        close: () => new Promise((done) => srv.close(() => done())),
        hits,
      });
    });
  });
}

const NORM = normalizeUiamConfig({ baseUrl: 'http://placeholder', tenantCode: 't1' });

describe('UiamHttp.request', () => {
  let fake: Awaited<ReturnType<typeof startFake>>;

  beforeAll(async () => {
    fake = await startFake(() => ({ status: 200, body: { ok: true } }));
  });
  afterAll(async () => {
    await fake.close();
  });

  function http(): UiamHttp {
    return new UiamHttp({ ...NORM, baseUrl: fake.url });
  }

  it('始终携带 X-Tenant-Code 头并回传 JSON 体', async () => {
    const out = (await http().request('GET', '/v1/ping')) as { ok: boolean };
    expect(out).toEqual({ ok: true });
    expect(fake.hits.at(-1)?.headers['x-tenant-code']).toBe('t1');
  });

  it('json 载荷以 application/json 发送', async () => {
    await http().request('POST', '/v1/echo', { json: { a: 1 } });
    const hit = fake.hits.at(-1)!;
    expect(hit.headers['content-type']).toContain('application/json');
    expect(hit.body).toBe(JSON.stringify({ a: 1 }));
  });

  it('bearer 透传 Authorization 头', async () => {
    await http().request('POST', '/v1/echo', { bearer: 'tk-1' });
    expect(fake.hits.at(-1)?.headers.authorization).toBe('Bearer tk-1');
  });

  it('4xx 语义码原样透出（400/401/409）', async () => {
    for (const status of [400, 401, 409]) {
      const h = new UiamHttp({ ...NORM, baseUrl: fake.url }, async () => new Response(JSON.stringify({ message: `boom-${status}` }), { status }));
      await expectIam(h.request('POST', '/v1/echo'), status);
    }
  });

  it('5xx 归一为 503', async () => {
    const h = new UiamHttp({ ...NORM, baseUrl: fake.url }, async () => new Response('server exploded', { status: 500 }));
    await expectIam(h.request('GET', '/v1/echo'), 503);
  });

  it('2xx 但 body 非法 JSON 归一为 503', async () => {
    const h = new UiamHttp({ ...NORM, baseUrl: fake.url }, async () => new Response('<html>not json</html>', { status: 200 }));
    await expectIam(h.request('GET', '/v1/echo'), 503);
  });

  it('网络故障（连接拒绝）归一为 503', async () => {
    // 占用后立即释放的端口，保证无监听。
    const taken = await startFake(() => ({ status: 200, body: {} }));
    const deadUrl = taken.url;
    await taken.close();
    const h = new UiamHttp({ ...NORM, baseUrl: deadUrl });
    const err = h.request('GET', '/v1/ping');
    await expectIam(err, 503);
  });

  it('超时归一为 503', async () => {
    const slow = await startFake(() => new Promise((wake) => setTimeout(() => wake({ status: 200, body: {} }), 500)));
    try {
      const h = new UiamHttp({ ...NORM, baseUrl: slow.url, timeoutMs: 50 });
      await expectIam(h.request('GET', '/v1/ping'), 503);
    } finally {
      await slow.close();
    }
  });
});

describe('S2STokenManager', () => {
  it('成功取令牌并缓存（两次调用只打一次 /oidc/token）', async () => {
    const fake = await startFake((req) => (req.url === '/oidc/token' ? { status: 200, body: { access_token: 'mt-1', expires_in: 3600 } } : { status: 200, body: {} }));
    try {
      const http = new UiamHttp({
        ...NORM,
        baseUrl: fake.url,
        clientId: 'svc',
        clientSecret: 'sec',
      });
      const s2s = new S2STokenManager(http);
      expect(await s2s.token()).toBe('mt-1');
      expect(await s2s.token()).toBe('mt-1');
      expect(fake.hits.filter((h) => h.path === '/oidc/token')).toHaveLength(1);
      // form 编码与 X-Tenant-Code
      const hit = fake.hits[0]!;
      expect(hit.headers['content-type']).toContain('application/x-www-form-urlencoded');
      expect(hit.headers['x-tenant-code']).toBe('t1');
      expect(hit.body).toContain('grant_type=client_credentials');
      expect(hit.headers.authorization).toMatch(/^Basic /);
      expect(new URLSearchParams(hit.body).has('client_secret')).toBe(false);
    } finally {
      await fake.close();
    }
  });

  it('S2S 凭证被拒归一为 401', async () => {
    const fake = await startFake(() => ({ status: 401, body: { message: 'bad secret' } }));
    try {
      const s2s = new S2STokenManager(new UiamHttp({ ...NORM, baseUrl: fake.url, clientId: 'svc', clientSecret: 'wrong' }));
      const err = s2s.token();
      await expectIam(err, 401);
    } finally {
      await fake.close();
    }
  });

  it('缺 clientId/clientSecret 时管理面能力恒 501（不静默降级）', async () => {
    const fake = await startFake(() => ({ status: 200, body: {} }));
    try {
      const s2s = new S2STokenManager(new UiamHttp({ ...NORM, baseUrl: fake.url }));
      await expectIam(s2s.token(), 501);
      expect(fake.hits).toHaveLength(0);
    } finally {
      await fake.close();
    }
  });

  it('响应缺 access_token 归一为 502（契约破裂显式暴露）', async () => {
    const fake = await startFake(() => ({ status: 200, body: { foo: 1 } }));
    try {
      const s2s = new S2STokenManager(new UiamHttp({ ...NORM, baseUrl: fake.url, clientId: 'svc', clientSecret: 'sec' }));
      const p = s2s.token();
      let err: unknown;
      try {
        await p;
      } catch (e) {
        err = e;
      }
      expect(isIamError(err)).toBe(true);
      expect((err as IamError).code).toBe(502);
    } finally {
      await fake.close();
    }
  });
});
