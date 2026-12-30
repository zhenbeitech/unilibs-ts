/**
 * 远端 JWKS RS256 本地验签（对位 unilibs-go/iam/uiam/jwks.go，TS 用 jose 成熟件
 * 替代 Go 手写验签）。
 *
 * 只认 RS256；exp 校验带 60s 时钟偏差；按配置校验 iss/aud——租户归属由 service 层
 * 的 tenant_code claim 校验兜底。验签失败一律 401；JWKS 端点不可用 503
 * （上游故障与令牌无效是两类错）。
 */

import { createRemoteJWKSet, jwtVerify } from 'jose';

import { newIamError } from '../api/errors.ts';

const CLOCK_TOLERANCE_S = 60;

/** JWKS 不可用类错误（网络故障/超时/非 200 响应）→ 503（jose v6 实测错误形态）。 */
function isJwksUnavailable(err: unknown): boolean {
  if (err instanceof TypeError) {
    return true;
  }
  const code = (err as { code?: string }).code ?? '';
  if (code === 'ERR_JWKS_TIMEOUT' || code === 'ERR_JWKS_FETCH_FAILED') {
    return true;
  }
  const msg = (err as Error).message ?? '';
  return code === 'ERR_JOSE_GENERIC' && msg.includes('Expected 200 OK');
}

export interface JwtVerifyChecks {
  /** 校验 aud claim（缺省不校验——租户归属由 service 层 tenant_code 兜底）。 */
  audience?: string;
  /** 校验 iss claim（缺省不校验）。 */
  issuer?: string;
}

export class UiamJwtVerifier {
  private readonly getKey: ReturnType<typeof createRemoteJWKSet>;
  private readonly checks: JwtVerifyChecks;

  constructor(jwksUrl: string, checks: JwtVerifyChecks = {}) {
    this.getKey = createRemoteJWKSet(new URL(jwksUrl));
    this.checks = checks;
  }

  /**
   * 验签并返回 claims；任何失败归一为 IamError（401/503）。
   *
   * 标识域归一：远端为兼容内部解析与存量消费方，JWT 中 `user_id`/`membership_id` 为内部雪花 id，
   * 对外 UUIDv7 随 `membership_uuid` claim 补发。当人类令牌携带非空 `membership_uuid` 时，
   * 将返回的 `membership_id`/`user_id` 归一到 UUID 域（并保留原值到 `uiam_internal_membership_id`），
   * 使宿主守卫与远端登录、建号返回的 membership UUID 同域一致。
   * 机器令牌、外锚定执行令牌（`external_execution=true`）及无 `membership_uuid` 的令牌原样透传。
   */
  async verify(token: string): Promise<Record<string, unknown>> {
    try {
      const { payload } = await jwtVerify(token, this.getKey, {
        algorithms: ['RS256'],
        clockTolerance: CLOCK_TOLERANCE_S,
        ...(this.checks.audience ? { audience: this.checks.audience } : {}),
        ...(this.checks.issuer ? { issuer: this.checks.issuer } : {}),
      });
      return normalizeMembershipUuidClaims(payload as Record<string, unknown>);
    } catch (err) {
      if (isJwksUnavailable(err)) {
        throw newIamError(503, 'uiam: 拉取 JWKS 失败');
      }
      const msg = (err as Error).message.slice(0, 120);
      throw newIamError(401, `uiam: 无效令牌：${msg}`);
    }
  }
}

function normalizeMembershipUuidClaims(claims: Record<string, unknown>): Record<string, unknown> {
  const membershipUuid = typeof claims['membership_uuid'] === 'string' ? claims['membership_uuid'].trim() : '';
  if (!membershipUuid) {
    return claims;
  }
  const externalExec = claims['external_execution'];
  if (externalExec === true || String(externalExec).toLowerCase() === 'true') {
    return claims;
  }
  const principalType = typeof claims['principal_type'] === 'string' ? claims['principal_type'].trim() : '';
  if (principalType !== '' && principalType !== 'user') {
    return claims;
  }
  const out: Record<string, unknown> = { ...claims };
  const rawInternal = claims['membership_id'] ?? claims['user_id'];
  if (typeof rawInternal === 'string' && rawInternal.length > 0 && rawInternal !== membershipUuid) {
    out['uiam_internal_membership_id'] = rawInternal;
  }
  out['membership_id'] = membershipUuid;
  out['user_id'] = membershipUuid;
  return out;
}
