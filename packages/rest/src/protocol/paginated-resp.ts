import { ApiProperty } from '@nestjs/swagger';
import { IsArray } from 'class-validator';
// protocol
import { PAGINATION } from './pagination-constants.ts';
import type { PageResult } from './page-result.ts';

export interface IPageOptions {
  page?: number;
  size?: number;
}

export interface IPageMetaParameterResp {
  pageOptions: IPageOptions;
  total: number;
}

/**
 * 分页元数据（REST_API_STANDARD §四.4）：`{ total, size, current, pages }`，
 * `pages = ⌈total/size⌉`、`current` 为当前页（注意与请求参数 page 同语义、定名 current）。
 * `has_next_page`/`has_previous_page` 等派生字段不采用（§十三，客户端由 current/pages 推导）。
 */
export class PaginationMetaResp {
  @ApiProperty({ description: '全量记录数', example: 100 })
  readonly total: number;

  @ApiProperty({ description: '每页数量', example: 20 })
  readonly size: number;

  @ApiProperty({ description: '当前页码（1-based）', example: 1 })
  readonly current: number;

  @ApiProperty({ description: '总页数 = ⌈total/size⌉', example: 5 })
  readonly pages: number;

  constructor({ pageOptions, total }: IPageMetaParameterResp) {
    const page = pageOptions?.page;
    const size = pageOptions?.size;
    this.current = typeof page === 'number' && Number.isInteger(page) && page > 0 ? page : 1;
    this.size = typeof size === 'number' && Number.isInteger(size) && size > 0 ? Math.min(size, PAGINATION.MAX_PAGE_SIZE) : PAGINATION.DEFAULT_PAGE_SIZE;
    this.total = typeof total === 'number' && Number.isFinite(total) ? Math.max(0, Math.trunc(total)) : 0;
    this.pages = this.total > 0 ? Math.ceil(this.total / this.size) : 0;
  }
}

/**
 * @deprecated 旧类名（存量消费方仍在用）。
 * 实现已切 §四.4 信封词汇（current/pages），随端点迁移到 PageResult 后删除此别名。
 */
export { PaginationMetaResp as PaginatedMetaResp };

/**
 * 列表分页信封（REST_API_STANDARD §六.2 全项目唯一）：
 * `{ data, pagination: { total, size, current, pages } }`。
 * 与 PageResult<T> 结构兼容（wire 字段全为单词，snake 转换不变形）。
 * 列表带信封、单对象不带；`meta`/`page`/`pageCount`/`hasNextPage` 等旧词汇废止。
 */
export class PaginatedResp<T> implements PageResult<T> {
  @IsArray()
  @ApiProperty({ isArray: true })
  readonly data: T[];

  @ApiProperty({ type: () => PaginationMetaResp })
  readonly pagination: PaginationMetaResp;

  constructor(data: T[], pagination: PaginationMetaResp) {
    this.data = data;
    this.pagination = pagination;
  }
}
