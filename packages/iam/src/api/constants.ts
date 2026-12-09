/**
 * IAM 契约常量（对位 unilibs-go/iam/api 各常量文件）。
 *
 * 这些是跨实现冻结的词表（wire 上出现的小写字符串），改值 = 契约变更。
 */

/** 活跃身份的约定状态值；其余状态一律禁止登录。 */
export const STATUS_NORMAL = 'normal';

/** 主体类型（Principal.principalType）；空串按 user 语义（既有会话兼容）。 */
export const PRINCIPAL_TYPE_USER = 'user';
export const PRINCIPAL_TYPE_MACHINE = 'machine';

/** 管理面层级（路由准入受众），与 RBAC 权限码正交。 */
export const TIER_PLATFORM = 'platform';
export const TIER_ENTERPRISE = 'enterprise';
export const TIER_WORKSPACE = 'workspace';
export const TIER_USER = 'user';

/** Tier 专属路由前缀（小写 code 同值）；tier → 前缀装配属宿主路由域。 */
export const TIER_URL_PREFIXES: Readonly<Record<string, string>> = {
  [TIER_PLATFORM]: '/platform',
  [TIER_ENTERPRISE]: '/enterprise',
  [TIER_WORKSPACE]: '/workspace',
  [TIER_USER]: '/user',
};

/**
 * 数据范围五值（wire 小写）。空 = all（缺省兜底）。
 * Local 内核不消费（EIAM 角色范围专用词表），词表先冻结。
 */
export const DATA_SCOPE_ALL = 'all';
export const DATA_SCOPE_DEPT_AND_SUB = 'dept_and_sub';
export const DATA_SCOPE_DEPT_ONLY = 'dept_only';
export const DATA_SCOPE_SELF = 'self';
export const DATA_SCOPE_CUSTOM = 'custom';

/** 内置超管角色：展开为注册表中的全部权限码（免注册）。 */
export const ROLE_SUPER_ADMIN = 'super_admin';
