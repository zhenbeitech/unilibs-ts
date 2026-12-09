/**
 * 租户选择能力面（0.6.0）：宿主 membership 目录 → 引擎租户门的契约。
 *
 * 引擎按「探测到 tenantSelectionStore」启用租户扩展：login 在凭证/MFA 门之后
 * 进租户门（0 租户 → 会话 tenantCode='' 平台管理员；1 租户 → 直接冻结；
 * >1 → PENDING_TENANT_SELECTION 携 selectionToken + availableTenants），
 * selectTenant 经 resolveMembershipContext fail-closed 校验归属后冻结签发。
 * 未装配时 selectTenant 恒 501——能力面显式缺席，不静默降级。
 */

/** 租户选择门的候选上下文：宿主 membership 目录的最小投影。 */
export interface TenantContext {
  tenantCode: string;
  tenantName?: string;
}

/**
 * 租户归属目录（宿主实现，B2 TenantMembershipSelectionStore 对位）：
 * login 租户门的候选来源 + selectTenant 的归属校验。
 */
export interface TenantSelectionStore {
  /** 身份的候选租户（login 租户门：0 直接放行 / 1 冻结 / n 进 pending 门）。 */
  listTenantCodesFor(identityId: string): Promise<TenantContext[]>;
  /** 归属校验：未命中/停用 → ERR_NOT_FOUND（404，fail-closed）。 */
  resolveMembershipContext(identityId: string, tenantCode: string): Promise<TenantContext>;
}

/** selectionToken 一次性中间票据 TTL（对位远端侧 selection_token 短时效语义）。 */
export const SELECTION_TOKEN_TTL_MS = 5 * 60 * 1000;
