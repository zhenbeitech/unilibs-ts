/**
 * IAM 通用类型（对位 unilibs-go/iam/api/types.go）。
 *
 * TS 侧属性用 camelCase（宿主经 @zhenbei/unilibs-rest-nest 蛇形序列化管道出网）；
 * 例外是 JWT claims——令牌是跨实现互操作载体，claim 键锁定 snake_case
 * （tenant_code/data_scope/ptype），与 Go 侧逐字节一致。
 */

/** 通用身份（认证凭证 + 基础身份）。identifier 是全局唯一登录标识，格式由宿主约定。 */
export interface Identity {
  id: string;
  identifier: string;
  displayName: string;
  email: string;
  phone: string;
  avatar: string;
  /** 活跃状态 = STATUS_NORMAL；其余一律禁止登录。 */
  status: string;
  /** 不透明扩展袋：宿主自有字段（nickname、phone_code……）随身份一起存取。 */
  attributes?: Record<string, unknown>;
}

/** 身份存储的完整行：通用身份字段 + 口令摘要。 */
export interface IdentityRecord extends Identity {
  passwordHash: string;
}

/**
 * 「已认证主体」：身份 + 会话 + 权限码。两种模式下鉴权方（中间件/守卫）统一
 * 消费的边界类型——令牌从哪来不影响它。
 */
export interface Principal extends Identity {
  /** 会话标识：opaque 模式即令牌对应会话行 id；jwt 模式为空。 */
  sessionId: string;
  /**
   * 该主体的权限码。opaque 模式登录时解析并冻结进会话；jwt 模式不带码，
   * verify 时现解析。
   */
  permissionCodes: string[];
  /** 管理面层级（路由准入用，与权限码正交）。空 = 不分层（内核模式）。 */
  tier: string;
  /** 会话钉死的租户。空 = 无租户上下文（内核）。业务 handler 不得接受客户端传入租户。 */
  tenantCode: string;
  /** 登录时冻结的数据范围（wire 小写五值）。空 = all。 */
  dataScope: string;
  /** 主体类型：user（缺省）/ machine。空按 user 语义。 */
  principalType: string;
}

/** 一次登录的产物。token 形态随模式：opaque = 不透明 UUID；jwt = HS256 JWT。 */
export interface IamSession {
  token: string;
  /** ISO-8601（REST_API_STANDARD §五.4：时间不出 epoch）。 */
  expiresAt: string;
  /**
   * 刷新令牌透传（0.4.1，仅 uiam 模式——平台令牌对形态；local 单令牌缺省）。
   * 宿主 enterprise 链路需要把平台 refresh 递给前端。
   */
  refreshToken?: string;
  /** 登录解析出的身份与权限码；宿主映射自家 DTO，不直接透传 token 之外的凭证面。 */
  principal: Principal;
}

/** 登录请求。tenantCode 是可选租户偏好 hint（非强绑定；内核模式无效果）。 */
export interface LoginRequest {
  identifier: string;
  password: string;
  tenantCode?: string;
}

export interface RegisterRequest {
  identifier: string;
  password: string;
  displayName?: string;
  email?: string;
  phone?: string;
  avatar?: string;
  attributes?: Record<string, unknown>;
}

/** 档案局部更新：字段缺省 = 不改；attributes 携带时浅合并进既有扩展袋。 */
export interface UpdateProfileRequest {
  displayName?: string;
  email?: string;
  phone?: string;
  avatar?: string;
  attributes?: Record<string, unknown>;
}

export interface ChangePasswordRequest {
  oldPassword: string;
  newPassword: string;
}

/**
 * 外部身份静默建档请求：identifier 为宿主自验外部凭证后得到的稳定标识
 * （如微信 openid）。无 password——建档身份不设本地口令（Login 恒 401），
 * 只能经 ExchangeSession 信任缝或后续改密进入。其余字段仅建档与空缺回填。
 */
export interface EnsureIdentityRequest {
  identifier: string;
  displayName?: string;
  avatar?: string;
  attributes?: Record<string, unknown>;
}

/** 多租户选择登录请求（内核模式恒 501；契约先冻结）。两条路径二选一。 */
export interface SelectTenantRequest {
  identifier: string;
  password: string;
  tenantCode: string;
  spaceCode?: string;
  selectionToken?: string;
}
