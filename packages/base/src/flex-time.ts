/**
 * 宽松 ISO-8601 时间解析（REST_API_STANDARD §五.4：时间一律 ISO-8601 字符串，不出 epoch）
 *
 * 纯函数（零依赖）：DTO 绑定层的 Transform 工厂在 @zhenbei/unilibs-ts-rest/serialize（那里才有
 * class-transformer peer）；解析语义统一在此处单点定义：
 *
 * - RFC3339 带时区偏移：`2026-10-06T10:00:00+08:00` / `2026-10-06T02:00:00Z` → 按原时区解析
 * - 无时区的日期时间：`2026-10-06T10:00:00` → 按服务器本地时区解析
 * - 纯日期：`2026-10-06` → 当日 00:00:00（本地时区）
 * - 非法形态（含 epoch 数字语义）→ 返回 null，交上层落 400（不静默吞错）
 */

const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const NAIVE_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** 解析宽松 ISO-8601；合法返回 Date，非法返回 null（上层 400） */
export function parseFlexTime(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (s === '') return null;
  if (RFC3339.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (NAIVE_DATETIME.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (DATE_ONLY.test(s)) {
    const d = new Date(`${s}T00:00:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** 序列化为 ISO-8601 UTC 字符串（wire 出网统一形态，§五.4）；非法输入抛错（契约内值不该出现） */
export function toIsoString(value: Date): string {
  return value.toISOString();
}
