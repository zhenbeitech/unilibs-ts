/**
 * RS256 执行令牌签发材质（0.7.0）：短时效执行令牌（agent/任务态）的签发侧，
 * 与 uiam JWKS 验签侧（uiam/jwks.ts，只认 RS256）同一算法轴。
 *
 * 契约：loadRs256KeyMaterial 吃 PKCS#8 私钥 PEM（坏 PEM → 400 形态 IamError），
 * 产出 kid + publicKeyJwk（喂宿主 JWKS 端点）+ signJwt。kid = 公钥 SPKI DER 的
 * SHA-256 hex 前 16 位（同钥跨次 load 稳定）；signJwt 注入 iat/exp（now+ttl，
 * 调用方自带值以注入为准），header 恒 {alg:'RS256', typ:'JWT', kid}，其余
 * claims 透传。jose 的 SignJWT/exportJWK 均异步，故两函数返回 Promise。
 */

import { createHash, createPrivateKey, createPublicKey } from 'node:crypto';

import { exportJWK, SignJWT } from 'jose';

import { newIamError } from '../api/errors.ts';

/** RS256 签发材质：kid 指纹 + 公钥 JWK（JWKS 发布用）+ 签发函数。 */
export interface Rs256KeyMaterial {
  readonly kid: string;
  readonly publicKeyJwk: {
    kty: 'RSA';
    n: string;
    e: string;
    kid: string;
    alg: 'RS256';
    use: 'sig';
  };
  signJwt(claims: Record<string, unknown>, ttlSeconds: number, now?: Date): Promise<{ token: string; expiresAt: Date }>;
}

/**
 * 装载 PKCS#8 私钥 PEM 为签发材质。公钥 JWK 与 kid 由私钥派生（不落盘）；
 * PEM 不可解析 → IamError（400 形态，宿主异常过滤器直接换错误体）。
 */
export async function loadRs256KeyMaterial(pem: string): Promise<Rs256KeyMaterial> {
  let privateKey: ReturnType<typeof createPrivateKey>;
  try {
    privateKey = createPrivateKey(pem);
  } catch {
    throw newIamError(400, 'rs256: 无效的 PKCS#8 私钥 PEM');
  }
  const publicKey = createPublicKey(privateKey);
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const kid = createHash('sha256').update(spkiDer).digest('hex').slice(0, 16);
  const jwk = await exportJWK(publicKey);
  // 非 RSA 私钥（如 EC 的 PKCS#8 PEM）解析得通但出不了 RS256 材质——同归 400，
  // 不让缺 n/e 的假 RSA JWK 流到宿主 JWKS 端点。
  if (jwk.kty !== 'RSA' || typeof jwk.n !== 'string' || typeof jwk.e !== 'string') {
    throw newIamError(400, 'rs256: 非 RSA 私钥');
  }
  return {
    kid,
    publicKeyJwk: { kty: 'RSA', n: jwk.n, e: jwk.e, kid, alg: 'RS256', use: 'sig' },
    async signJwt(claims, ttlSeconds, now = new Date()) {
      const iat = Math.floor(now.getTime() / 1000);
      const expiresAt = new Date((iat + ttlSeconds) * 1000);
      // 浅拷贝再签：jose 的 setClaim 会原地改 payload，不污染调用方对象
      const token = await new SignJWT({ ...claims })
        .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid })
        .setIssuedAt(iat)
        .setExpirationTime(iat + ttlSeconds)
        .sign(privateKey);
      return { token, expiresAt };
    },
  };
}
