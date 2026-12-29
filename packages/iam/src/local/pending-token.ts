/**
 * 认证中间态一次性票据存储契约（0.6.0）+ 内置内存实现。
 *
 * pendingToken 是 login 中间门（租户选择）与二次端点（selectTenant）的衔接
 * 凭证，语义与 MFA 票据一致：一次性（读取即删）、短 TTL、未知/过期 → null。
 * 生产宿主经 deps.pendingStore 自备 Redis 实现；缺省落内存实现
 * （本地开发/测试形态）。
 */

import { newUuid } from '@zhenbei/unilibs-ts-base';

/** 票据载荷。kind 锁定 'tenant-selection'（后续门种类在此扩展）。 */
export interface PendingPayload {
  kind: 'tenant-selection';
  identityId: string;
}

/** 一次性 pending 票据存储：put 签发 token；take 消费（读取即删）。 */
export interface PendingTokenStore {
  put(payload: PendingPayload, ttlMs: number): Promise<string>;
  /** 消费票据：一次性——读取即删；未知/过期 → null。 */
  take(token: string): Promise<PendingPayload | null>;
}

/** 进程内内存实现（缺省形态）。过期票据消费时惰性清理。 */
export class MemoryPendingTokenStore implements PendingTokenStore {
  private readonly tokens = new Map<string, { payload: PendingPayload; expiresAt: number }>();
  private readonly now: () => Date;

  constructor(now: () => Date = () => new Date()) {
    this.now = now;
  }

  async put(payload: PendingPayload, ttlMs: number): Promise<string> {
    const token = newUuid();
    this.tokens.set(token, { payload: { ...payload }, expiresAt: this.now().getTime() + ttlMs });
    return token;
  }

  async take(token: string): Promise<PendingPayload | null> {
    const row = this.tokens.get(token);
    if (!row) return null;
    // 一次性语义：无论有效与否，读取即删（过期行顺带清理）。
    this.tokens.delete(token);
    if (row.expiresAt <= this.now().getTime()) return null;
    return { ...row.payload };
  }
}
