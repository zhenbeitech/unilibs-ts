/**
 * Tier 守卫原语（对位 unilibs-go/iam/api/tier.go）。
 *
 * tier 是管理面层级（路由准入受众），与 RBAC 权限码正交——两个独立执行点：
 * requireTier 管「能不能进这个面」，操作粒度权限码判定由宿主切面单独做。
 * 「tier → 前缀集」装配（含平台受众别名前缀等）属宿主路由注册域机制，
 * 由宿主中间件用 tierMatchesPath 组合实现。
 */

import { ERR_FORBIDDEN, ERR_UNAUTHORIZED } from './errors.ts';
import { TIER_URL_PREFIXES } from './constants.ts';
import type { Principal } from './types.ts';

/** 该层级的专属路由前缀；未知/空层级返回空串（无专属前缀，matchPath 恒 false）。 */
export function tierUrlPrefix(tier: string): string {
  return TIER_URL_PREFIXES[tier] ?? '';
}

/**
 * 段精确匹配：path === prefix || path 以 prefix + '/' 开头。
 * 绝不用朴素 startsWith——/user 前缀不能放行 /users。空/未知层级恒 false。
 */
export function tierMatchesPath(tier: string, path: string): boolean {
  const prefix = tierUrlPrefix(tier);
  if (prefix === '') return false;
  return path === prefix || path.startsWith(`${prefix}/`);
}

/**
 * 守卫执行点（受众判定）：无会话身份 → 401；tier 与 want 不符 → 403。
 * 比较是严格相等：空 tier（内核会话，未分层）不匹配任何层级（含 user 层）——
 * 分层路由面只放行显式持该层级的会话（fail-closed）。
 */
export function requireTier(principal: Principal | null | undefined, want: string): void {
  if (!principal || principal.id === '') {
    throw ERR_UNAUTHORIZED;
  }
  if (principal.tier !== want) {
    throw ERR_FORBIDDEN;
  }
}
