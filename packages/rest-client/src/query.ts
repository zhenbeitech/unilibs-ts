/**
 * 标准列表查询装配（正本 REST_API_STANDARD §四：q / filter / page / size / sort），
 * 后端各栈 rest 模块查询协议（Go rest/query、Kotlin unilibs-query）的前端对应件。
 *
 * rsql 构造实现（buildRsqlFilter/buildRsqlSort/camelToSnake 与 ProTable 参数映射）
 * 的正本暂驻 @zhenbei/unilibs-utils（先于本包存在，消费方在用其根入口）；本模块聚合
 * re-export 该构造面，并补齐「一次装配整组标准 query 参数」的入口 buildListQuery。
 * RSQL 解析器不在本包：前端是构造侧，解析归服务端（正本 §十四）。
 */

import {
  buildRsqlFilter,
  buildRsqlSort,
  camelToSnake,
  proTableRequestToStandardParams,
  proTableToStandardParams,
  type ProTablePagination,
  type ProTableSorter,
  type RsqlCondition,
  type RsqlOp,
  type RsqlOrGroup,
  type RsqlSortField,
  type StandardListParams,
} from '@zhenbei/unilibs-utils';

import { DEFAULT_PAGE, DEFAULT_SIZE, clampPage, clampSize } from './pagination.js';

export {
  buildRsqlFilter,
  buildRsqlSort,
  camelToSnake,
  proTableRequestToStandardParams,
  proTableToStandardParams,
  type ProTablePagination,
  type ProTableSorter,
  type RsqlCondition,
  type RsqlOp,
  type RsqlOrGroup,
  type RsqlSortField,
  type StandardListParams,
};

/** 标准列表查询入参（filter/sort 可传预构造串或结构化条件；selector 白名单归服务端） */
export interface RestListQuery {
  /** 自由文本关键词（空白视为未传；命中字段集由服务端定义，不进 RSQL） */
  q?: string;
  /** RSQL filter：预构造串或条件数组（数组经 buildRsqlFilter；空条件产出 undefined） */
  filter?: string | Array<RsqlCondition | RsqlOrGroup>;
  /** 1-based 页码（钳制 ≥1，缺省 1） */
  page?: number;
  /** 页大小（钳制 [1,100]，缺省 20） */
  size?: number;
  /** 排序：预构造串或字段数组（数组经 buildRsqlSort，`-` 前缀 = 降序） */
  sort?: string | Array<RsqlSortField> | Array<string>;
}

/**
 * 装配标准列表 query 参数（GET /{resource}?q=&filter=&page=&size=&sort=）。
 *
 * @returns 键值记录，可直接喂 URLSearchParams 或 utils toQueryString；
 *   page/size 恒出现（钳制后），q/filter/sort 无有效值时省略（后端空白视为未传）。
 *
 * @example
 * ```ts
 * buildListQuery({
 *   q: '张三',
 *   filter: [{ selector: 'stage', op: 'eq', value: 'FOLLOWING' }],
 *   page: 2,
 *   size: 20,
 *   sort: [{ field: 'created_at', order: 'desc' }],
 * });
 * // { q: '张三', filter: 'stage==FOLLOWING', page: '2', size: '20', sort: '-created_at' }
 * ```
 */
export function buildListQuery(query: RestListQuery): Record<string, string> {
  const filter =
    typeof query.filter === 'string'
      ? query.filter.trim()
      : buildRsqlFilter(query.filter ?? []);
  const sort =
    typeof query.sort === 'string'
      ? query.sort.trim()
      : buildRsqlSort(query.sort ?? []);
  const q = query.q?.trim();

  const result: Record<string, string> = {
    page: String(clampPage(query.page ?? DEFAULT_PAGE)),
    size: String(clampSize(query.size ?? DEFAULT_SIZE)),
  };
  if (q) result['q'] = q;
  if (filter) result['filter'] = filter;
  if (sort) result['sort'] = sort;
  return result;
}
