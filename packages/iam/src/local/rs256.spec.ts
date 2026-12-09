/**
 * RS256 执行令牌签发材质单测（0.7.0）：真 RSA 2048 密钥对前置内存生成
 * （generateKeyPairSync，不落盘静态密钥）；验签侧复用 uiam 同款 jose 件
 * （publicKeyJwk 经 importJWK 构键 → jwtVerify），锁 kid 派生稳定性与
 * claims 透传契约。
 */

import { generateKeyPairSync } from 'node:crypto';

import { decodeJwt, importJWK, jwtVerify } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';

import { IamError } from '../api/errors.ts';
import { loadRs256KeyMaterial } from './rs256.ts';

describe('loadRs256KeyMaterial + signJwt（RS256 执行令牌）', () => {
  let pem: string;

  beforeAll(() => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  });

  it('signJwt 输出经 jose jwtVerify（publicKeyJwk 构键）验签通过且 payload 逐 claim 透传', async () => {
    const material = await loadRs256KeyMaterial(pem);
    const now = new Date();
    const claims = { sub: 'exec-1', tenant_code: 't1', job_id: 'job-9', ctx: { span: 's1' } };
    const { token } = await material.signJwt(claims, 300, now);
    const key = await importJWK(material.publicKeyJwk, 'RS256');
    const { payload, protectedHeader } = await jwtVerify(token, key, { algorithms: ['RS256'] });
    expect(protectedHeader.alg).toBe('RS256');
    expect(protectedHeader.typ).toBe('JWT');
    expect(protectedHeader.kid).toBe(material.kid);
    expect(payload.sub).toBe('exec-1');
    expect(payload.tenant_code).toBe('t1');
    expect(payload.job_id).toBe('job-9');
    expect(payload.ctx).toEqual({ span: 's1' });
    expect(payload.iat).toBe(Math.floor(now.getTime() / 1000));
  });

  it('exp - iat === ttlSeconds（注入的时效不受调用方 claims 干预）；expiresAt 与 exp claim 对齐', async () => {
    const material = await loadRs256KeyMaterial(pem);
    const now = new Date('2026-11-12T10:00:00Z');
    // 调用方自带 iat/exp 也以注入为准（signJwt 是唯一时效权威）
    const { token, expiresAt } = await material.signJwt({ sub: 'exec-2', iat: 1, exp: 2 }, 90, now);
    const claims = decodeJwt(token);
    expect(claims.iat).toBe(Math.floor(now.getTime() / 1000));
    expect(claims.exp! - claims.iat!).toBe(90);
    expect(expiresAt.getTime()).toBe(claims.exp! * 1000);
  });

  it('header.kid === material.kid 且 kid 对同一密钥稳定（两次 load 相同，16 位 hex）', async () => {
    const m1 = await loadRs256KeyMaterial(pem);
    const m2 = await loadRs256KeyMaterial(pem);
    expect(m2.kid).toBe(m1.kid);
    expect(m1.kid).toMatch(/^[0-9a-f]{16}$/);
    expect(m2.publicKeyJwk.kid).toBe(m2.kid);
    expect(m2.publicKeyJwk.n).toBe(m1.publicKeyJwk.n);
    // 缺省 now：默认取当前时刻，验签即时有效
    const { token } = await m2.signJwt({ sub: 'exec-3' }, 60);
    const key = await importJWK(m2.publicKeyJwk, 'RS256');
    const { protectedHeader } = await jwtVerify(token, key, { algorithms: ['RS256'] });
    expect(protectedHeader.kid).toBe(m2.kid);
  });

  it('publicKeyJwk 含 kty/n/e/kid/alg/use', async () => {
    const material = await loadRs256KeyMaterial(pem);
    expect(material.publicKeyJwk).toMatchObject({
      kty: 'RSA',
      alg: 'RS256',
      use: 'sig',
      kid: material.kid,
    });
    expect(material.publicKeyJwk.n).toBeTruthy();
    expect(material.publicKeyJwk.e).toBeTruthy();
  });

  it('坏 PEM → IamError（400 形态）', async () => {
    const badPems = ['', 'not-a-pem', '-----BEGIN PRIVATE KEY-----\nZ2FyYmFnZQ==\n-----END PRIVATE KEY-----\n'];
    for (const bad of badPems) {
      const err = await loadRs256KeyMaterial(bad).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(IamError);
      expect((err as IamError).code).toBe(400);
    }
    // 非 RSA 私钥（EC 的 PKCS#8 PEM）解析得通也非 RS256 材质 → 同 400 形态
    const { privateKey: ecKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const ecPem = ecKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const err = await loadRs256KeyMaterial(ecPem).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(IamError);
    expect((err as IamError).code).toBe(400);
  });
});
