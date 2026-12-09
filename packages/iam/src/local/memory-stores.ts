/**
 * 内存态默认存储（对位 unilibs-go/iam/local 的 GORM 默认 store 在 TS 侧的角色）。
 *
 * 进程内 Map 实现：`createIam()` 不带 deps 时开箱即用（本地开发/测试），
 * 也是「其他项目开箱接入的默认形态」的行为参照。生产持久化由宿主自备
 * （Prisma 等）按 IdentityStore/SessionStore/RoleAssignmentStore 契约实现。
 * 身份存储同时实现 LoginThrottleStore——引擎构造期结构探测后登录节流自动启用。
 */

import { ERR_CONFLICT, ERR_NOT_FOUND } from '../api/errors.ts';
import type { IdentityStore, IdentityUpdate } from '../api/identity-store.ts';
import type { IdentityRecord } from '../api/types.ts';
import type {
  LoginThrottleStore,
  RoleAssignmentStore,
  SessionRecord,
  SessionStore,
  SessionToucher,
} from './stores.ts';

interface LoginFailureRow {
  count: number;
  lastFailAt: Date;
}

/** 身份主数据 + 登录失败计数的内存实现。 */
export class MemoryIdentityStore implements IdentityStore, LoginThrottleStore {
  private readonly byId = new Map<string, IdentityRecord>();
  private readonly idByIdentifier = new Map<string, string>();
  private readonly failures = new Map<string, LoginFailureRow>();
  private readonly now: () => Date;

  constructor(now: () => Date = () => new Date()) {
    this.now = now;
  }

  async create(rec: IdentityRecord): Promise<void> {
    if (this.idByIdentifier.has(rec.identifier)) throw ERR_CONFLICT;
    this.byId.set(rec.id, { ...rec, attributes: rec.attributes ? { ...rec.attributes } : undefined });
    this.idByIdentifier.set(rec.identifier, rec.id);
  }

  async get(identityId: string): Promise<IdentityRecord> {
    const rec = this.byId.get(identityId);
    if (!rec) throw ERR_NOT_FOUND;
    return cloneRecord(rec);
  }

  async getByIdentifier(identifier: string): Promise<IdentityRecord> {
    const id = this.idByIdentifier.get(identifier);
    if (id === undefined) throw ERR_NOT_FOUND;
    return this.get(id);
  }

  async listByIds(identityIds: string[]): Promise<IdentityRecord[]> {
    const out: IdentityRecord[] = [];
    for (const id of identityIds) {
      const rec = this.byId.get(id);
      if (rec) out.push(cloneRecord(rec));
    }
    return out;
  }

  async count(): Promise<number> {
    return this.byId.size;
  }

  async update(identityId: string, fields: IdentityUpdate): Promise<void> {
    const rec = this.byId.get(identityId);
    if (!rec) throw ERR_NOT_FOUND;
    if (fields.displayName !== undefined) rec.displayName = fields.displayName;
    if (fields.email !== undefined) rec.email = fields.email;
    if (fields.phone !== undefined) rec.phone = fields.phone;
    if (fields.avatar !== undefined) rec.avatar = fields.avatar;
    if (fields.status !== undefined) rec.status = fields.status;
    if (fields.passwordHash !== undefined) rec.passwordHash = fields.passwordHash;
    // attributes 按 IdentityStore 契约整体替换。
    if (fields.attributes !== undefined) rec.attributes = { ...fields.attributes };
  }

  async countLoginFailures(identifier: string, now: Date, windowMs: number): Promise<number> {
    const row = this.failures.get(identifier);
    if (!row) return 0;
    if (now.getTime() - row.lastFailAt.getTime() >= windowMs) return 0;
    return row.count;
  }

  async recordLoginFailure(identifier: string, now: Date, windowMs: number): Promise<void> {
    const row = this.failures.get(identifier);
    if (!row) {
      this.failures.set(identifier, { count: 1, lastFailAt: now });
      return;
    }
    row.count = now.getTime() - row.lastFailAt.getTime() >= windowMs ? 1 : row.count + 1;
    row.lastFailAt = now;
  }

  async clearLoginFailures(identifier: string): Promise<void> {
    this.failures.delete(identifier);
  }
}

function cloneRecord(rec: IdentityRecord): IdentityRecord {
  return { ...rec, attributes: rec.attributes ? { ...rec.attributes } : undefined };
}

/** 不透明会话的内存实现（含滑动续期能力）。 */
export class MemorySessionStore implements SessionStore, SessionToucher {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly now: () => Date;

  constructor(now: () => Date = () => new Date()) {
    this.now = now;
  }

  async create(sess: SessionRecord): Promise<void> {
    this.sessions.set(sess.id, { ...sess, permissionCodes: [...sess.permissionCodes] });
  }

  async get(token: string): Promise<SessionRecord> {
    const sess = this.sessions.get(token);
    if (!sess) throw ERR_NOT_FOUND;
    // 过期即删（惰性清理），调用方拿到 ERR_NOT_FOUND，与不存在同义。
    if (sess.expiresAt.getTime() <= this.now().getTime()) {
      this.sessions.delete(token);
      throw ERR_NOT_FOUND;
    }
    return { ...sess, permissionCodes: [...sess.permissionCodes] };
  }

  async touchSession(token: string, expiresAt: Date): Promise<void> {
    const sess = this.sessions.get(token);
    // 未知令牌幂等；已过期行留给 get 惰性清理。
    if (!sess || sess.expiresAt.getTime() <= this.now().getTime()) return;
    sess.expiresAt = expiresAt;
  }

  async delete(token: string): Promise<void> {
    this.sessions.delete(token);
  }

  async deleteByIdentity(identityId: string): Promise<void> {
    for (const [token, sess] of this.sessions) {
      if (sess.identityId === identityId) this.sessions.delete(token);
    }
  }
}

/** 「身份 → 角色」授权的内存实现（listRoleNames 按角色名排序返回，稳定可比）。 */
export class MemoryRoleAssignmentStore implements RoleAssignmentStore {
  private readonly byIdentity = new Map<string, Set<string>>();

  async listRoleNames(identityId: string): Promise<string[]> {
    return [...(this.byIdentity.get(identityId) ?? [])].sort();
  }

  async setRoleNames(identityId: string, roleNames: string[]): Promise<void> {
    this.byIdentity.set(identityId, new Set(roleNames));
  }
}
