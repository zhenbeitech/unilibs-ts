import http from 'node:http';
import type { AddressInfo } from 'node:net';
import crypto from 'node:crypto';

import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { IamError } from '../api/errors.ts';
import { UiamJwtVerifier } from './jwks.ts';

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

const KID = 'test-kid-1';

describe('UiamJwtVerifier', () => {
  let keyPair: Awaited<ReturnType<typeof generateKeyPair>>;
  let jwksUrl: string;
  let closeSrv: () => Promise<void>;
  /** JWKS 端点故障开关。 */
  let jwksFail = false;

  beforeAll(async () => {
    keyPair = await generateKeyPair('RS256');
    const publicJwk = await exportJWK(keyPair.publicKey);
    const srv = http.createServer((req, res) => {
      if (jwksFail) {
        res.writeHead(500).end('boom');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ keys: [{ kid: KID, ...publicJwk }] }));
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    jwksUrl = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/oauth2/jwks.json`;
    closeSrv = () => new Promise((done) => srv.close(() => done()));
  });
  afterAll(async () => {
    await closeSrv();
  });

  async function sign(claims: Record<string, unknown>, alg: 'RS256' | 'HS256' = 'RS256', kid: string = KID): Promise<string> {
    if (alg === 'HS256') {
      return new SignJWT(claims).setProtectedHeader({ alg, kid }).sign(new TextEncoder().encode('hs-secret'));
    }
    return new SignJWT(claims).setProtectedHeader({ alg, kid }).sign(keyPair.privateKey);
  }

  it('RS256 验签通过并返回 claims', async () => {
    const token = await sign({ sub: 'u1', phone: '13800000000', tenant_code: 't1' });
    const verifier = new UiamJwtVerifier(jwksUrl);
    const claims = (await verifier.verify(token)) as Record<string, unknown>;
    expect(claims.sub).toBe('u1');
    expect(claims.phone).toBe('13800000000');
    expect(claims.tenant_code).toBe('t1');
  });

  it('签名篡改归一为 401', async () => {
    const token = await sign({ sub: 'u1' });
    const parts = token.split('.');
    const signature = Buffer.from(parts[2]!, 'base64url');
    signature[0] = signature[0]! ^ 1;
    const forged = `${parts[0]}.${parts[1]}.${signature.toString('base64url')}`;
    await expectIam(new UiamJwtVerifier(jwksUrl).verify(forged), 401);
  });

  it('非 RS256（HS256）拒绝 401', async () => {
    const token = await sign({ sub: 'u1' }, 'HS256');
    await expectIam(new UiamJwtVerifier(jwksUrl).verify(token), 401);
  });

  it('过期令牌拒绝 401（60s 时钟偏差不豁免 1 小时超期）', async () => {
    const token = await sign({ sub: 'u1', exp: Math.floor(Date.now() / 1000) - 3600 });
    await expectIam(new UiamJwtVerifier(jwksUrl).verify(token), 401);
  });

  it('未知 kid 拒绝 401', async () => {
    const token = await sign({ sub: 'u1' }, 'RS256', 'unknown-kid');
    await expectIam(new UiamJwtVerifier(jwksUrl).verify(token), 401);
  });

  it('JWKS 端点故障归一为 503', async () => {
    jwksFail = true;
    try {
      const token = await sign({ sub: 'u1', jti: crypto.randomUUID() });
      await expectIam(new UiamJwtVerifier(jwksUrl).verify(token), 503);
    } finally {
      jwksFail = false;
    }
  });

  it('0.4.4：配置 audience 时 aud 不符拒绝 401；配置 issuer 时 iss 不符拒绝 401', async () => {
    const token = await sign({ sub: 'u1', tenant_code: 't1', aud: 'app-a', iss: 'https://iam' });
    const v = new UiamJwtVerifier(jwksUrl, { audience: 'app-a', issuer: 'https://iam' });
    await expect(v.verify(token)).resolves.toMatchObject({ sub: 'u1' });
    const wrongAud = new UiamJwtVerifier(jwksUrl, { audience: 'app-b' });
    await expectIam(v && wrongAud.verify(token), 401);
    const wrongIss = new UiamJwtVerifier(jwksUrl, { audience: 'app-a', issuer: 'https://other' });
    await expectIam(wrongIss.verify(token), 401);
  });

  it('非三段式令牌拒绝 401', async () => {
    await expectIam(new UiamJwtVerifier(jwksUrl).verify('not-a-jwt'), 401);
  });

  it('人类令牌携带 membership_uuid 时归一 membership_id 与 user_id 到 UUID 域，并保留雪花原值', async () => {
    const token = await sign({
      sub: 'alice',
      user_id: '10086001',
      membership_id: '10086001',
      membership_uuid: '0195a000-0000-7000-8000-000000000001',
      tenant_code: 't1',
    });
    const claims = await new UiamJwtVerifier(jwksUrl).verify(token);
    expect(claims.membership_id).toBe('0195a000-0000-7000-8000-000000000001');
    expect(claims.user_id).toBe('0195a000-0000-7000-8000-000000000001');
    expect(claims.membership_uuid).toBe('0195a000-0000-7000-8000-000000000001');
    expect(claims.uiam_internal_membership_id).toBe('10086001');
  });

  it('机器令牌或外锚定执行令牌不触发 membership_uuid 归一', async () => {
    const machineToken = await sign({
      sub: 'svc-client',
      principal_type: 'machine',
      membership_id: '20001',
      membership_uuid: '0195a000-0000-7000-8000-000000000002',
    });
    const machineClaims = await new UiamJwtVerifier(jwksUrl).verify(machineToken);
    expect(machineClaims.membership_id).toBe('20001');

    const execToken = await sign({
      sub: 'svc-client',
      principal_type: 'workflow-runner',
      external_execution: true,
      user_id: '20001',
      membership_id: '20001',
      membership_uuid: '0195a000-0000-7000-8000-000000000002',
    });
    const execClaims = await new UiamJwtVerifier(jwksUrl).verify(execToken);
    expect(execClaims.membership_id).toBe('20001');
    expect(execClaims.user_id).toBe('20001');
  });
});
