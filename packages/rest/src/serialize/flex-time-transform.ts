import { Transform } from 'class-transformer';
// base
import { parseFlexTime } from '@zhenbei/unilibs-ts-base';

/**
 * 宽松 ISO-8601 时间字段的 DTO 绑定 Transform（REST_API_STANDARD §五.4）
 *
 * 解析语义单点在 @zhenbei/unilibs-ts-base 的 parseFlexTime（RFC3339 带偏移 / 无时区日期时间 /
 * 纯日期）；本工厂只做 class-transformer 接线：
 *
 * - 空串/null/undefined → undefined（视为未传）
 * - 可解析 → Date 实例（毫秒精度保留）
 * - 不可解析 → 原样透传，交 @IsDateString/@IsDate 类校验落 400（不静默吞错）
 *
 * @example
 * ```typescript
 * class QueryRangeReq {
 *   @Transform(flexTime, { toClassOnly: true })
 *   @IsDate()
 *   @IsOptional()
 *   since?: Date;
 * }
 * ```
 */
export function flexTime({ value }: { value: unknown }): unknown {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  const parsed = parseFlexTime(value);
  return parsed ?? value;
}
