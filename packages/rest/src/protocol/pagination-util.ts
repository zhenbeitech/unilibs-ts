// protocol
import { PAGINATION } from './pagination-constants.ts';
import { PaginationMetaResp } from './paginated-resp.ts';

/**
 * 分页工具类（§四.4 信封词汇；与 Pages 门面语义一致，类形态消费方用）
 */
export class PaginationUtil {
  /**
   * 创建分页元数据（total/size/current/pages，pages=⌈total/size⌉）
   */
  static createMeta(page: number, pageSize: number, total: number): PaginationMetaResp {
    return new PaginationMetaResp({ pageOptions: { page, size: pageSize }, total });
  }

  /**
   * 计算偏移量（SQL SKIP）：page=1,size=10 → 0；page=2,size=10 → 10
   */
  static getSkip(page: number, pageSize: number): number {
    const safePage = Math.max(1, page);
    const safePageSize = Math.max(1, pageSize);
    return (safePage - 1) * safePageSize;
  }

  /**
   * 计算总页数：pages = ⌈total/size⌉，空集为 0
   */
  static calcTotalPages(total: number, pageSize: number): number {
    const safeTotal = Math.max(0, total);
    const safePageSize = Math.max(1, pageSize);
    return safeTotal > 0 ? Math.ceil(safeTotal / safePageSize) : 0;
  }

  /**
   * 规范化分页参数：非整数落默认值，整数钳制到 [DEFAULT_PAGE]×[MIN,MAX]_PAGE_SIZE
   */
  static normalizeParams(page: number, pageSize: number): { page: number; pageSize: number } {
    const safePage = Math.max(PAGINATION.DEFAULT_PAGE, page);
    const safePageSize = Math.max(PAGINATION.MIN_PAGE_SIZE, Math.min(PAGINATION.MAX_PAGE_SIZE, pageSize));

    return {
      page: Number.isInteger(page) ? safePage : PAGINATION.DEFAULT_PAGE,
      pageSize: Number.isInteger(pageSize) ? safePageSize : PAGINATION.DEFAULT_PAGE_SIZE,
    };
  }
}
