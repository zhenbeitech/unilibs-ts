import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@zhenbei/unilibs-rest';
/** 分页配置常量（§四.4：page 1-based 默认 1；size 默认 20 上限 100） */
export const PAGINATION = {
  /** 默认页码 */
  DEFAULT_PAGE,

  /** 默认每页数量 */
  DEFAULT_PAGE_SIZE,

  /** 最小每页数量 */
  MIN_PAGE_SIZE: 1,

  /** 最大每页数量 */
  MAX_PAGE_SIZE,

  /** 页码参数名 */
  PAGE_PARAM: 'page',

  /** 每页数量参数名 */
  PAGE_SIZE_PARAM: 'size',

  /** 分页元数据中的总记录数键名 */
  TOTAL_KEY: 'total',
} as const;

/** 分页配置类型 */
export type PaginationConfig = typeof PAGINATION;
