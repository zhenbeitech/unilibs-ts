/**
 * local 模式专属存储契约（对位 unilibs-go/iam/local/store.go / throttle.go / session.go）。
 *
 * 身份主数据契约（IdentityStore）在 api 层；这里只有 local 引擎直接消费的
 * 会话 / 角色授权 / 登录节流三类，与两个可选能力探测面（SessionToucher、
 * LoginThrottleStore 能力挂在身份存储上——引擎构造期结构探测）。
 */

import { ERR_CONFLICT, ERR_NOT_FOUND, newIamError } from '../api/errors.ts';
import type { IdentityRecord } from '../api/types.ts';

/** 一条不透明会话，id 即令牌本身。权限码与（EIAM 扩展）会话上下文在签发时冻结进行。 */
export interface SessionRecord {
  id: string;
  identityId: string;
  permissionCodes: string[];
  backendTier: string;
  tenantCode: string;
  dataScope: string;
  principalType: string;
  createdAt: Date;
  expiresAt: Date;
}

/** 不透明令牌的会话存储。 */
export interface SessionStore {
  create(sess: SessionRecord): Promise<void>;
  /** 返回未过期会话；不存在或已过期一律 ERR_NOT_FOUND（过期行应顺带删除）。 */
  get(token: string): Promise<SessionRecord>;
  /** 幂等删除。 */
  delete(token: string): Promise<void>;
  /** 吊销某身份的全部会话（全端踢出）。 */
  deleteByIdentity(identityId: string): Promise<void>;
}

/** SessionStore 的可选能力：滑动续期用。只改写未过期会话的过期时刻；未知令牌幂等。 */
export interface SessionToucher {
  touchSession(token: string, expiresAt: Date): Promise<void>;
}

/** 「身份 → 角色」多对多存储；角色权限码由 api.PermissionRegistry 静态定义，这里只存授权关系。 */
export interface RoleAssignmentStore {
  listRoleNames(identityId: string): Promise<string[]>;
  /** 全量替换某身份的角色集。 */
  setRoleNames(identityId: string, roleNames: string[]): Promise<void>;
}

/**
 * 登录失败计数（锁定）。引擎在 login 前查有效计数、密码比对失败后记录、成功后
 * 清零。身份存储实现本接口时节流自动启用（结构探测）；三个方法的失败均按
 * 尽力而为处理——计数查询失败放行登录（可用性优先），记录/清零失败静默忽略。
 */
export interface LoginThrottleStore {
  /** 截至 now 仍有效的失败计数：距上次失败超过 window 的过期计数视作 0；行缺失计 0。 */
  countLoginFailures(identifier: string, now: Date, windowMs: number): Promise<number>;
  /** 记录一次失败：窗口内累计 +1，窗口外重置为 1。 */
  recordLoginFailure(identifier: string, now: Date, windowMs: number): Promise<void>;
  /** 登录成功后清零（幂等）。 */
  clearLoginFailures(identifier: string): Promise<void>;
}

/** 宿主自定义权限钩子：在注册表静态映射之外追加权限码（如从业务库推导）。抛错则该次解析按空集兜底。 */
export type PermissionResolver = (rec: IdentityRecord) => Promise<string[]>;

/**
 * 把「记录不存在 / 唯一冲突」类错误归一为 ERR_NOT_FOUND / ERR_CONFLICT 哨兵，
 * 供自备存储的宿主实现复用（Prisma P2025/P2002 等方言码在此收敛）。
 */
export function normalizeStoreErr(err: unknown): unknown {
  const code = prismaErrorCode(err);
  if (code === 'P2002') return ERR_CONFLICT;
  if (code === 'P2025') return ERR_NOT_FOUND;
  const msg = err instanceof Error ? err.message : String(err);
  if (/UNIQUE constraint failed|duplicate key value|CONFLICT|Error 1062/i.test(msg)) {
    return ERR_CONFLICT;
  }
  return err;
}

function prismaErrorCode(err: unknown): string | undefined {
  if (err != null && typeof err === 'object' && 'code' in err) {
    const code = (err as { code: unknown }).code;
    if (typeof code === 'string' && /^P2\d{3}$/.test(code)) return code;
  }
  return undefined;
}
