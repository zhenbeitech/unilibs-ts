import { RestInputError } from '../input-error.ts';

/**
 * 分页信封与构造门面（REST_API_STANDARD §四.4 / §六.2）
 *
 * 列表信封全项目唯一：`{ data, pagination: { total, size, page, pages } }`，
 * `pages = ⌈total/size⌉`、`page` 为当前页；请求侧参数仍是 `page`/`size`。
 * 客户端统一读 `data`；`has_next_page` 等派生字段不采用（规范 §十三）。
 *
 * 参照通用 `Pages` 门面（of/slice/all/empty/clampPage/clampSize）：
 * - `Pages.of`      —— SQL 级分页：data 已是当前页行，total 为全量计数
 * - `Pages.slice`   —— 内存切片：对全量数组切出当前页（量级可控的页面型资源）
 * - `Pages.all`     —— 全量包裹：字典/父资源子列表，不切片（total=len, page=1, size=len）
 * - `Pages.empty`   —— 空页
 */

/** 分页参数钳制上限（§四.4：size 默认 20、上限 100，超出钳制不报错） */
export const MAX_PAGE_SIZE = 100;

/** size 默认值 */
export const DEFAULT_PAGE_SIZE = 20;

/** page 默认值（1-based） */
export const DEFAULT_PAGE = 1;

/** 分页元数据 */
export interface PaginationMeta {
  /** 全量记录数 */
  total: number;
  /** 每页数量（信封包裹形态 = 数据长度） */
  size: number;
  /** 当前页码（1-based；注意与请求参数 page 同语义，规范定名 page） */
  page: number;
  /** 总页数 = ⌈total/size⌉ */
  pages: number;
}

/** 列表分页信封 */
export interface PageResult<T> {
  data: T[];
  pagination: PaginationMeta;
}

function safeTotal(total: number): number {
  if (!Number.isFinite(total)) {
    return 0;
  }
  return Math.max(0, Math.trunc(total));
}

/** pages = ⌈total/size⌉；size<1（全量包裹空集）时无分页语义，返回 0 */
function pagesOf(total: number, size: number): number {
  return size >= 1 ? Math.ceil(total / size) : 0;
}

/**
 * 分页构造门面
 */
export const Pages = {
  /**
   * page 钳制：非整数 400（§四.4），<1 钳到 1
   */
  clampPage(page: number): number {
    if (!Number.isInteger(page)) {
      throw new RestInputError('page 需为整数');
    }
    return Math.max(1, page);
  },

  /**
   * size 钳制：非整数 400；<1 钳到 1（防 ⌈⌉ 除零）；>100 钳到 100 不报错
   */
  clampSize(size: number): number {
    if (!Number.isInteger(size)) {
      throw new RestInputError('size 需为整数');
    }
    if (size < 1) {
      return 1;
    }
    return Math.min(size, MAX_PAGE_SIZE);
  },

  /**
   * SQL 级分页：调用方已完成 take/skip 查询，data 为当前页行、total 为全量计数
   */
  of<T>(data: T[], total: number, page: number, size: number): PageResult<T> {
    const currentPage = Pages.clampPage(page);
    const pageSize = Pages.clampSize(size);
    const safe = safeTotal(total);
    return { data, pagination: { total: safe, size: pageSize, page: currentPage, pages: pagesOf(safe, pageSize) } };
  },

  /**
   * 内存切片：对全量数组切出当前页（total = 数组长度）
   */
  slice<T>(all: T[], page: number, size: number): PageResult<T> {
    const currentPage = Pages.clampPage(page);
    const pageSize = Pages.clampSize(size);
    const total = all.length;
    const data = all.slice((currentPage - 1) * pageSize, currentPage * pageSize);
    return { data, pagination: { total, size: pageSize, page: currentPage, pages: pagesOf(total, pageSize) } };
  },

  /**
   * 全量包裹：字典/父资源子列表，量级可控不切片（§六.2：total=len, page=1, size=len）
   * 空集时 size=0、pages=0（⌈0/0⌉ 无意义，取 0 防 NaN）。
   */
  all<T>(items: T[]): PageResult<T> {
    const total = items.length;
    return { data: items, pagination: { total, size: total, page: 1, pages: total === 0 ? 0 : 1 } };
  },

  /**
   * 空页
   */
  empty<T>(page: number = DEFAULT_PAGE, size: number = DEFAULT_PAGE_SIZE): PageResult<T> {
    return Pages.of<T>([], 0, page, size);
  },

  /**
   * Prisma take/skip 换算（SQL 级分页用）
   */
  toSkipTake(page: number, size: number): { skip: number; take: number } {
    const currentPage = Pages.clampPage(page);
    const pageSize = Pages.clampSize(size);
    return { skip: (currentPage - 1) * pageSize, take: pageSize };
  },
};
