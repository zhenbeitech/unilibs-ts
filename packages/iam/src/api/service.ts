/**
 * IAM Service 契约（对位 unilibs-go/iam/api/service.go 的 api.Service，18 方法；
 * 0.6.0 起 refresh 纳入契约面）。
 *
 * local 与 uiam 实现共同满足本接口；宿主只依赖本接口即可面向接口编程。
 * 未装配的能力面（如内核模式下的 selectTenant）恒抛 501，绝不静默降级。
 */

import type {
  ChangePasswordRequest,
  EnsureIdentityRequest,
  Identity,
  IamSession,
  LoginRequest,
  Principal,
  RegisterRequest,
  SelectTenantRequest,
  UpdateProfileRequest,
} from './types.ts';

export interface IamService {
  /** 注册身份：identifier 非空且口令达最小长度，否则 400；撞唯一标识 409。 */
  register(req: RegisterRequest): Promise<Identity>;
  count(): Promise<number>;
  /** 登录：空 identifier 400；节流锁定 429；凭证错/未命中 401（不泄露存在性）；非活跃 403。 */
  login(req: LoginRequest): Promise<IamSession>;
  /** 令牌验签还原主体：无效/过期 401；身份已删 401；非活跃 403。 */
  verify(token: string): Promise<Principal>;
  /** 登出（幂等）：opaque 删会话行；jwt 无吊销能力恒 no-op。 */
  logout(token: string): Promise<void>;
  /**
   * 会话续期（0.6.0）：local=滑动续期后同 token 返回重建 session（无滑动能力
   * 时仅确认未过期）；uiam=refresh_token 换新令牌并重建 principal。无效/过期
   * → 401（调用方引导重登）。
   */
  refresh(token: string): Promise<IamSession>;
  get(identityId: string): Promise<Identity>;
  getByIdentifier(identifier: string): Promise<Identity>;
  listByIds(identityIds: string[]): Promise<Identity[]>;
  updateProfile(identityId: string, req: UpdateProfileRequest): Promise<Identity>;
  changePassword(identityId: string, req: ChangePasswordRequest): Promise<void>;
  /** 管理面重置口令（不校验旧口令）。 */
  resetPassword(identityId: string, newPassword: string): Promise<void>;
  /** 整体替换身份角色集（未装配角色存储 → 501）。 */
  assignRoles(identityId: string, roleNames: string[]): Promise<void>;
  listRoleNames(identityId: string): Promise<string[]>;
  /** MFA 二次验证：local 内核未实现，恒 501。 */
  verifyMfa(mfaToken: string, code: string): Promise<IamSession>;
  /**
   * 多租户选择登录：local 内核未装配租户扩展，恒 501。
   */
  selectTenant(req: SelectTenantRequest): Promise<IamSession>;
  /**
   * 无密码签发会话（信任缝）：宿主已自验外部凭证后服务端内部调用，
   * 绝不映射公开端点。未命中 404（内部缝无需防枚举）；非活跃 403。
   */
  exchangeSession(identifier: string): Promise<IamSession>;
  /** 外部身份 get-or-create 静默建档（信任缝）：命中仅回填空缺，未命中建空口令摘要身份。 */
  ensureIdentity(req: EnsureIdentityRequest): Promise<Identity>;
}
