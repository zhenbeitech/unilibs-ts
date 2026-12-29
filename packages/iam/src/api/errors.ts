/**
 * IAM 错误体系（对位 unilibs-go/iam/api/errors.go）。
 *
 * IamError 是本 kit 唯一的终态错误类型：code = HTTP 语义状态码，msg = 开发者
 * 诊断文本（不面向终端用户）。宿主异常过滤器（如 @zhenbei/unilibs-ts-rest 的
 * GlobalExceptionFilter）按 statusCodeOf 换算成统一错误体。
 *
 * IamPendingError 表示认证流程被中间门拦截（MFA 二次验证 / 多租户选择），
 * 非最终失败：宿主取出 mfaToken / selectionToken 提交对应二次端点。
 * Local 内核暂不产生它（verifyMfa/selectTenant 恒 501），契约先冻结。
 */

/** 本 kit 唯一的终态错误类型（code = HTTP 状态码）。宿主可直接换回自家错误类型。 */
export class IamError extends Error {
  readonly code: number;
  readonly msg: string;

  constructor(code: number, msg: string) {
    super(`iam: ${code} ${msg}`);
    this.name = 'IamError';
    this.code = code;
    this.msg = msg;
  }
}

/** 构造带具体诊断文本的错误。 */
export function newIamError(code: number, msg: string): IamError {
  return new IamError(code, msg);
}

// 预置哨兵错误；需要更具体诊断文本时用 newIamError 同码新建。
// 存储层「记录不存在 / 唯一冲突」也归一到后两个哨兵（IdentityStore 契约）。
export const ERR_BAD_REQUEST = new IamError(400, 'bad request');
export const ERR_UNAUTHORIZED = new IamError(401, 'unauthorized');
export const ERR_FORBIDDEN = new IamError(403, 'forbidden');
export const ERR_NOT_FOUND = new IamError(404, 'not found');
export const ERR_CONFLICT = new IamError(409, 'conflict');
export const ERR_TOO_MANY_REQUESTS = new IamError(429, 'too many requests');
export const ERR_INTERNAL = new IamError(500, 'internal error');
export const ERR_NOT_IMPLEMENTED = new IamError(501, 'not implemented');
export const ERR_SERVICE_UNAVAILABLE = new IamError(503, 'service unavailable');

/** Pending 门种类（IamPendingError.kind 取值）。 */
export const PENDING_MFA = 'mfa_required';
export const PENDING_TENANT_SELECTION = 'tenant_selection_required';
export const PENDING_SPACE_SELECTION = 'space_selection_required';

/** 租户选择门的候选租户（wire：available_tenants 条目 {id,code,name,logo}）。 */
export interface TenantRef {
  id: string;
  code: string;
  name: string;
  logo: string;
}

/** 空间选择门的候选空间（wire：available_spaces 条目 {id,code,name,tenant_id}；0.4.1）。 */
export interface SpaceRef {
  id: string;
  code: string;
  name: string;
  tenantId: string;
}

/** 认证流程被中间门拦截（非最终失败）：宿主取中间凭证提交二次端点。 */
export class IamPendingError extends Error {
  readonly code: number;
  readonly kind: string;
  readonly mfaToken: string;
  readonly selectionToken: string;
  readonly availableTenants: TenantRef[];
  readonly availableSpaces: SpaceRef[];

  constructor(init: {
    code: number;
    kind: string;
    mfaToken?: string;
    selectionToken?: string;
    availableTenants?: TenantRef[];
    availableSpaces?: SpaceRef[];
  }) {
    super(`iam: ${init.code} pending ${init.kind}`);
    this.name = 'IamPendingError';
    this.code = init.code;
    this.kind = init.kind;
    this.mfaToken = init.mfaToken ?? '';
    this.selectionToken = init.selectionToken ?? '';
    this.availableTenants = init.availableTenants ?? [];
    this.availableSpaces = init.availableSpaces ?? [];
  }
}

/** IamError 类型判定（含子类实例）。 */
export function isIamError(err: unknown): err is IamError {
  return err instanceof IamError;
}

/** IamPendingError 类型判定。 */
export function isIamPendingError(err: unknown): err is IamPendingError {
  return err instanceof IamPendingError;
}

/** 提取错误的 HTTP 状态码；非 IamError/IamPendingError 一律按 500 处理。 */
export function statusCodeOf(err: unknown): number {
  if (err instanceof IamError) return err.code;
  if (err instanceof IamPendingError) return err.code;
  return 500;
}
