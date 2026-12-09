/**
 * 身份主数据持久化契约（对位 unilibs-go/iam/api/store.go 的 IdentityStore）。
 *
 * 实现必须把「记录不存在 / 唯一冲突」分别归一为 ERR_NOT_FOUND / ERR_CONFLICT
 * 哨兵（或 newIamError 同码实例——消费方只按 code 语义识别），实现方只认这两个信号。
 * 自备存储（如 Prisma）的方言错误归一可参考 local/stores.ts 的 normalizeStoreErr。
 */

import type { IdentityRecord } from './types.ts';

/**
 * IdentityStore.update 的字段白名单（TS 类型即白名单：Go 侧 map + CheckFields
 * 的运行时校验，在这里由编译期收口）。attributes 是整体替换；passwordHash 供
 * 改密路径写入。
 */
export type IdentityUpdate = Partial<
  Pick<
    IdentityRecord,
    'displayName' | 'email' | 'phone' | 'avatar' | 'status' | 'attributes' | 'passwordHash'
  >
>;

/** 身份主数据存储。宿主自备实现对接既有表，或用 local 的内存实现。 */
export interface IdentityStore {
  /** 唯一冲突归一 ERR_CONFLICT。 */
  create(rec: IdentityRecord): Promise<void>;
  /** 不存在归一 ERR_NOT_FOUND。 */
  get(identityId: string): Promise<IdentityRecord>;
  /** 不存在归一 ERR_NOT_FOUND。 */
  getByIdentifier(identifier: string): Promise<IdentityRecord>;
  /** 入参序返回命中的行（缺失跳过）。 */
  listByIds(identityIds: string[]): Promise<IdentityRecord[]>;
  count(): Promise<number>;
  /** 按 IdentityUpdate 白名单局部更新；不存在归一 ERR_NOT_FOUND。 */
  update(identityId: string, fields: IdentityUpdate): Promise<void>;
}
