/**
 * local 模式配置与归一（对位 unilibs-go/iam/local/config.go）。
 *
 * 时长一律毫秒数（对位 Go 的 time.Duration）；默认值与 Go 侧逐项一致。
 */

import { newIamError } from '../api/errors.ts';

/** 令牌模式。 */
export const TOKEN_MODE_OPAQUE = 'opaque';
export const TOKEN_MODE_JWT = 'jwt';

/** 默认值（对位 Go：7 天 / cost 10 / 最小 6 / 5 次失败 × 15 分钟窗口）。 */
export const DEFAULT_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const DEFAULT_BCRYPT_COST = 10;
export const DEFAULT_PASSWORD_MIN = 8;
/** 密码上限（0.5.0，8-64 策略）。 */
export const DEFAULT_PASSWORD_MAX = 64;
export const DEFAULT_LOGIN_MAX_FAILURES = 5;
export const DEFAULT_LOGIN_FAIL_WINDOW_MS = 15 * 60 * 1000;

export interface LocalIamConfig {
  /** 会话令牌形态：opaque（默认）| jwt。 */
  tokenMode?: string;
  /** 仅 jwt 模式使用（HS256 密钥），jwt 模式必填。 */
  jwtSecret?: string;
  /** 令牌有效期（毫秒）：opaque 会话与 JWT 的 exp 共用。默认 7 天。 */
  tokenTtlMs?: number;
  /**
   * opaque 会话滑动续期：每次验签命中把过期时刻重置为 now+TTL（活跃用户无感，
   * 连续不活跃满 TTL 失效）。仅 opaque 生效（要求会话存储支持 touch）；默认 false。
   */
  tokenSliding?: boolean;
  /** bcrypt cost，默认 10（4–31；纯 JS 实现下 cost 每 +1 耗时翻倍，重负载慎调高）。 */
  bcryptCost?: number;
  /** 密码最小长度，默认 8（0.5.0 破坏性：6→8，8-64 策略）。 */
  passwordMinLen?: number;
  /** 密码最大长度，默认 64。 */
  passwordMaxLen?: number;
  /** 登录节流：窗口内密码失败达该次数后锁定（正确密码也 429），成功清零。0 → 默认 5；负数 → 显式关闭。 */
  loginMaxFailures?: number;
  /** 失败计数窗口（毫秒）：距上次失败超过该时长计数归零。<=0 → 默认 15 分钟。 */
  loginFailWindowMs?: number;
}

/** 归一后的 local 配置（全部字段带定值）。 */
export interface NormalizedLocalIamConfig {
  tokenMode: string;
  jwtSecret: string;
  tokenTtlMs: number;
  tokenSliding: boolean;
  bcryptCost: number;
  passwordMinLen: number;
  passwordMaxLen: number;
  loginMaxFailures: number;
  loginFailWindowMs: number;
}

/** 补齐默认值并校验必填项；非法配置抛 500（iam config: ...）。 */
export function normalizeLocalIamConfig(cfg: LocalIamConfig = {}): NormalizedLocalIamConfig {
  const tokenMode = cfg.tokenMode ?? TOKEN_MODE_OPAQUE;
  if (tokenMode !== TOKEN_MODE_OPAQUE && tokenMode !== TOKEN_MODE_JWT) {
    throw newIamError(500, 'iam config: local.token_mode 必须是 opaque 或 jwt');
  }
  const tokenTtlMs = cfg.tokenTtlMs && cfg.tokenTtlMs > 0 ? cfg.tokenTtlMs : DEFAULT_TOKEN_TTL_MS;
  const bcryptCost = cfg.bcryptCost && cfg.bcryptCost > 0 ? cfg.bcryptCost : DEFAULT_BCRYPT_COST;
  if (bcryptCost < 4 || bcryptCost > 31) {
    throw newIamError(500, 'iam config: local.bcrypt_cost 超出 bcrypt 允许范围（4–31）');
  }
  if (tokenMode === TOKEN_MODE_JWT && !cfg.jwtSecret) {
    throw newIamError(500, 'iam config: local.jwt 模式必须配置 jwt_secret');
  }
  return {
    tokenMode,
    jwtSecret: cfg.jwtSecret ?? '',
    tokenTtlMs,
    tokenSliding: cfg.tokenSliding ?? false,
    bcryptCost,
    passwordMinLen:
      cfg.passwordMinLen && cfg.passwordMinLen > 0 ? cfg.passwordMinLen : DEFAULT_PASSWORD_MIN,
    passwordMaxLen:
      cfg.passwordMaxLen && cfg.passwordMaxLen > 0 ? cfg.passwordMaxLen : DEFAULT_PASSWORD_MAX,
    // 0 → 默认；负数原样保留（显式关闭节流的哨兵值）。
    loginMaxFailures:
      cfg.loginMaxFailures === undefined || cfg.loginMaxFailures === 0
        ? DEFAULT_LOGIN_MAX_FAILURES
        : cfg.loginMaxFailures,
    loginFailWindowMs:
      cfg.loginFailWindowMs && cfg.loginFailWindowMs > 0
        ? cfg.loginFailWindowMs
        : DEFAULT_LOGIN_FAIL_WINDOW_MS,
  };
}
