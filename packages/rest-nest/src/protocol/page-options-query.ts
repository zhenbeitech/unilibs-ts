import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsInt, IsOptional, IsString } from 'class-validator';
import { Transform } from 'class-transformer';
// protocol
import { OrderEnum } from './order-enum.ts';
import { PAGINATION } from './pagination-constants.ts';

/**
 * 整数分页参数钳制 Transform 工厂（语义同 parsePageQuery：
 * 空值→undefined 视为未传；非整数原样透传交 @IsInt 落 400；整数钳制到 [min, max] 不报错）。
 */
export function parseClampedInt(min: number, max?: number) {
  return ({ value }: { value: unknown }): unknown => {
    if (value === undefined || value === null || value === '') {
      return undefined;
    }
    const n = typeof value === 'string' ? Number(value) : value;
    if (typeof n !== 'number' || !Number.isFinite(n) || !Number.isInteger(n)) {
      return n;
    }
    if (n < min) {
      return min;
    }
    if (max !== undefined && n > max) {
      return max;
    }
    return n;
  };
}

/**
 * PageOptionsQuery（DTO 类装载形态的分页基类，REST_API_STANDARD §四.4）
 *
 * 分页钳制语义：page 1-based 默认 1（<1 钳到 1、非整数 400）；
 * size 默认 20、上限 100（超限钳制到 100 不报错、非整数 400）。
 * 与 parsePageQuery（函数解析形态）是同一协议的两种接入方式——
 * DTO 形态经 ValidationPipe 的 @Query() 类绑定，附 OpenAPI 文档注解。
 */
export class PageOptionsQuery {
  /**
   * 页码（1-based）。<1 钳到 1；非整数 400。
   */
  @ApiPropertyOptional({ type: Number, minimum: 1, default: PAGINATION.DEFAULT_PAGE, description: '页码（1-based）；<1 钳到 1，非整数 400' })
  @IsInt()
  @IsOptional()
  @Transform(parseClampedInt(PAGINATION.DEFAULT_PAGE), { toClassOnly: true })
  readonly page: number = PAGINATION.DEFAULT_PAGE;

  /**
   * 每页数量。默认 20；>100 钳到 100 不报错；非整数 400。
   */
  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: PAGINATION.MAX_PAGE_SIZE, default: PAGINATION.DEFAULT_PAGE_SIZE, description: '每页数量；默认 20，>100 钳到 100 不报错' })
  @IsInt()
  @IsOptional()
  @Transform(parseClampedInt(PAGINATION.MIN_PAGE_SIZE, PAGINATION.MAX_PAGE_SIZE), { toClassOnly: true })
  readonly size: number = PAGINATION.DEFAULT_PAGE_SIZE;

  /**
   * 排序（§四.6）：逗号分隔多字段、`-` 前缀降序（如 `-createdAt,name`）。
   * selector 合法性由各资源端点按白名单校验（本基类只承载原始串）；
   * 每端点必须定义默认排序（未传 sort 时端点自落）。
   */
  @ApiPropertyOptional({ description: '排序，逗号分隔多字段、`-` 前缀降序，例：-createdAt,name', example: '-createdAt' })
  @IsOptional()
  @IsString()
  readonly sort?: string;

  /**
   * @deprecated 旧排序参数（orderBy + orderType 双参数，§四.6 已定标为 sort）。
   * 兼容窗口保留：消费方迁移 sort 后删除（§十二.1 改名须旧值兼容窗口）。
   */
  @ApiPropertyOptional({ description: '（弃用，改用 sort）排序字段', default: 'id', deprecated: true })
  @IsOptional()
  @IsString()
  readonly orderBy?: string;

  /**
   * @deprecated 同 orderBy，随 sort 迁移一并删除。
   */
  @ApiPropertyOptional({ enum: OrderEnum, default: OrderEnum.DESC, deprecated: true })
  @IsEnum(OrderEnum)
  @IsOptional()
  readonly orderType?: OrderEnum = OrderEnum.DESC;
}
