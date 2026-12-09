/**
 * MFA（TOTP）存储契约（0.5.0，对位宿主侧 local 的 TOTP 能力）。
 *
 * 引擎按「探测到 mfa 且身份已 enrolled」启用 MFA 门：login 抛 PENDING_MFA
 * （mfaToken 为一次性票据），verifyMfa 消费票据 + 校验 TOTP 后签发会话。
 * 未装配（mfa 缺省）时 verifyMfa 恒 501——能力面显式缺席，不静默降级。
 */

export interface MfaStore {
  /** 身份是否已启用 MFA（有 secret 且启用）。 */
  isEnrolled(identityId: string): Promise<boolean>;
  /** 取 base32 编码的 TOTP 共享密钥（未启用时返回空串）。 */
  getTotpSecret(identityId: string): Promise<string>;
  /** 签发一次性 MFA 中间票据（login → verifyMfa 的衔接凭证，短 TTL）。 */
  issueMfaTicket(identityId: string, ttlMs: number): Promise<string>;
  /** 消费票据返回 identityId；无效/过期/重放返回 null（一次性语义）。 */
  consumeMfaTicket(mfaToken: string): Promise<string | null>;
}
