/**
 * 会话令牌签发器（对位 unilibs-go/iam/local/token.go）。
 *
 * 两种实现：OpaqueIssuer（默认——不透明 UUID 即会话主键，可吊销/全端踢出/
 * 滑动续期）与 JwtIssuer（无状态 HS256，无吊销能力，Logout 恒 no-op）。
 * JWT claims 键形（sub/iat/exp + tier/tenant_code/data_scope/ptype，空值省略）
 * 是跨实现互操作载体，与 Go 侧逐字节对齐——改动 = 契约变更。
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

import { newUuid } from '@zhenbei/unilibs-ts-base';

import { ERR_NOT_FOUND, ERR_UNAUTHORIZED, newIamError } from '../api/errors.ts';
import type { Principal } from '../api/types.ts';
import type { SessionRecord, SessionStore, SessionToucher } from './stores.ts';

/** 签发结果：令牌 + 过期时刻。 */
export interface IssuedToken {
  token: string;
  expiresAt: Date;
}

/**
 * 签发器还原的中间主体：opaque 填 sessionId 与冻结的 permissionCodes；
 * jwt 不带权限码（undefined——引擎验签时现解析）。对外边界类型仍是
 * api.Principal（verify 返回时权限码恒有值）。
 */
export type ResolvedPrincipal = Omit<Principal, 'permissionCodes'> & {
  permissionCodes?: string[];
};

/**
 * 会话令牌签发/还原/吊销。issue 时 opaque 实现落会话行（principal 必须已带
 * 解析好的权限码）；resolve 的语义见 ResolvedPrincipal。
 */
export interface SessionIssuer {
  issue(principal: Principal, now: Date): Promise<IssuedToken>;
  resolve(token: string, now: Date): Promise<ResolvedPrincipal>;
  /** 吊销令牌，必须幂等；jwt 实现恒 no-op。 */
  revoke(token: string): Promise<void>;
}

/** 会话存储的 SessionToucher 能力探测（可选实现）。 */
export function asSessionToucher(store: SessionStore): SessionToucher | undefined {
  return typeof (store as Partial<SessionToucher>).touchSession === 'function'
    ? (store as SessionStore & SessionToucher)
    : undefined;
}

/**
 * 不透明令牌：随机 UUID 即会话主键，权限码在签发时冻结进会话行。
 * sliding = true 时启用滑动续期：resolve 命中即把过期时刻重置为 now+ttl，
 * 活跃用户无感，连续不活跃满 ttl 后失效；续期落盘失败被忽略，不阻断鉴权。
 */
export class OpaqueIssuer implements SessionIssuer {
  private readonly sessions: SessionStore;
  private readonly toucher: SessionToucher | undefined;
  private readonly ttlMs: number;
  private readonly sliding: boolean;

  constructor(sessions: SessionStore, ttlMs: number, sliding = false) {
    this.sessions = sessions;
    this.toucher = asSessionToucher(sessions);
    this.ttlMs = ttlMs;
    this.sliding = sliding;
  }

  async issue(principal: Principal, now: Date): Promise<IssuedToken> {
    const token = newUuid();
    const expiresAt = new Date(now.getTime() + this.ttlMs);
    await this.sessions.create({
      id: token,
      identityId: principal.id,
      permissionCodes: principal.permissionCodes,
      backendTier: principal.tier,
      tenantCode: principal.tenantCode,
      dataScope: principal.dataScope,
      principalType: principal.principalType,
      createdAt: now,
      expiresAt,
    });
    return { token, expiresAt };
  }

  async resolve(token: string, now: Date): Promise<ResolvedPrincipal> {
    let sess: SessionRecord;
    try {
      sess = await this.sessions.get(token);
    } catch (err) {
      // 不存在与过期同义（get 已归一 ERR_NOT_FOUND），对调用方统一 401 语义。
      throw err === ERR_NOT_FOUND ? ERR_UNAUTHORIZED : err;
    }
    if (this.sliding && this.toucher) {
      try {
        await this.toucher.touchSession(token, new Date(now.getTime() + this.ttlMs));
      } catch {
        // 续期落盘失败被忽略，不阻断本次鉴权。
      }
    }
    return {
      id: sess.identityId,
      identifier: '',
      displayName: '',
      email: '',
      phone: '',
      avatar: '',
      status: '',
      sessionId: sess.id,
      permissionCodes: sess.permissionCodes,
      tier: sess.backendTier,
      tenantCode: sess.tenantCode,
      dataScope: sess.dataScope,
      principalType: sess.principalType,
    };
  }

  async revoke(token: string): Promise<void> {
    await this.sessions.delete(token);
  }
}

/** JWT claims（HS256）。空值省略——旧令牌不含这些键，resolve 读到缺省 = 旧行为。 */
interface JwtClaims {
  sub: string;
  iat: number;
  exp: number;
  tier?: string;
  tenant_code?: string;
  data_scope?: string;
  ptype?: string;
}

function b64urlEncode(json: unknown): string {
  return Buffer.from(JSON.stringify(json), 'utf8').toString('base64url');
}

function hmac(secret: string, data: string): Buffer {
  return createHmac('sha256', secret).update(data).digest();
}

/** 无状态 HS256 会话令牌（alg/exp/sub 约定；机器令牌 sub = client_id）。 */
export class JwtIssuer implements SessionIssuer {
  private readonly secret: string;
  private readonly ttlMs: number;

  constructor(secret: string, ttlMs: number) {
    this.secret = secret;
    this.ttlMs = ttlMs;
  }

  async issue(principal: Principal, now: Date): Promise<IssuedToken> {
    const expDate = new Date(now.getTime() + this.ttlMs);
    const claims: JwtClaims = {
      sub: principal.id,
      iat: Math.floor(now.getTime() / 1000),
      exp: Math.floor(expDate.getTime() / 1000),
    };
    if (principal.tier !== '') claims.tier = principal.tier;
    if (principal.tenantCode !== '') claims.tenant_code = principal.tenantCode;
    if (principal.dataScope !== '') claims.data_scope = principal.dataScope;
    if (principal.principalType !== '') claims.ptype = principal.principalType;
    const head = b64urlEncode({ alg: 'HS256', typ: 'JWT' });
    const body = b64urlEncode(claims);
    const sig = hmac(this.secret, `${head}.${body}`).toString('base64url');
    return { token: `${head}.${body}.${sig}`, expiresAt: expDate };
  }

  async resolve(token: string, now: Date): Promise<ResolvedPrincipal> {
    const parts = token.split('.');
    if (parts.length !== 3) throw ERR_UNAUTHORIZED;
    const [head, body, sig] = parts;
    let header: { alg?: unknown };
    let claims: JwtClaims;
    try {
      header = JSON.parse(Buffer.from(head, 'base64url').toString('utf8'));
      claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    } catch {
      throw ERR_UNAUTHORIZED;
    }
    // 签名方法强制 HS256（alg 替换 / none 攻击面在此关闭）。
    if (header.alg !== 'HS256') throw ERR_UNAUTHORIZED;
    let got: Buffer;
    try {
      got = Buffer.from(sig, 'base64url');
    } catch {
      throw ERR_UNAUTHORIZED;
    }
    const expect = hmac(this.secret, `${head}.${body}`);
    if (got.length !== expect.length || !timingSafeEqual(got, expect)) {
      throw ERR_UNAUTHORIZED;
    }
    if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now.getTime()) {
      throw ERR_UNAUTHORIZED;
    }
    if (!claims.sub) throw newIamError(401, 'token missing subject');
    return {
      id: claims.sub,
      identifier: '',
      displayName: '',
      email: '',
      phone: '',
      avatar: '',
      status: '',
      sessionId: '',
      // jwt 令牌不带权限码：留 undefined，引擎验签时现解析。
      permissionCodes: undefined,
      tier: claims.tier ?? '',
      tenantCode: claims.tenant_code ?? '',
      dataScope: claims.data_scope ?? '',
      principalType: claims.ptype ?? '',
    };
  }

  async revoke(): Promise<void> {
    // jwt 无吊销能力：恒 no-op。断流改由 verify 的状态面执法。
  }
}
