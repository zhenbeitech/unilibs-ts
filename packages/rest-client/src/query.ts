import { buildRsqlFilter, buildRsqlSort, type RsqlCondition, type RsqlOrGroup, type RsqlSortField } from './rsql.js';
import { DEFAULT_PAGE, DEFAULT_SIZE, clampPage, clampSize } from './pagination.js';
export * from './rsql.js';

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
  const filter = typeof query.filter === 'string' ? query.filter.trim() : buildRsqlFilter(query.filter ?? []);
  const sort = typeof query.sort === 'string' ? query.sort.trim() : buildRsqlSort(query.sort ?? []);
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
