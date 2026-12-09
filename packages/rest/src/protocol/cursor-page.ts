/**
 * cursor 游标翻页信封（REST_API_STANDARD §四.5）
 *
 * 唯一形态 `{ data, next_cursor }`：键名与 offset 信封对齐（`data`）+ snake_case（`next_cursor`）；
 * 旧 `{items, nextCursor}` 双词表形态废止。**`next_cursor = null` 显式表示到底**
 * （不是键缺席——缺席无法与「未实现」区分，null 是契约内的显式终值）。
 * 不承诺 total；cursor 对客户端不透明（编码的排序键），禁止解析。
 *
 * 键本身即 snake_case，经 snake 转换拦截器（snakecase-keys 幂等）不变换。
 */
export interface CursorPage<T> {
  data: T[];

  /** 下页游标；null = 到底 */
  next_cursor: string | null;
}

/**
 * CursorPage 构造门面（语义对齐 Pages 门面的极小集）
 */
export const CursorPages = {
  /**
   * 由 hasMore + 尾条游标构造：hasMore 为假或尾条游标缺失均落显式 null（到底）
   */
  of<T>(data: T[], hasMore: boolean, lastCursor?: string | null): CursorPage<T> {
    return { data, next_cursor: hasMore && lastCursor ? lastCursor : null };
  },

  /**
   * 直接给定 next_cursor：null/undefined 归一为显式 null
   */
  wrap<T>(data: T[], nextCursor?: string | null): CursorPage<T> {
    return { data, next_cursor: nextCursor ?? null };
  },

  /**
   * 是否还有下页：仅看 next_cursor 非空串（null/'' 均为到底）
   */
  hasMore<T>(page: CursorPage<T>): boolean {
    return typeof page.next_cursor === 'string' && page.next_cursor.length > 0;
  },
};
