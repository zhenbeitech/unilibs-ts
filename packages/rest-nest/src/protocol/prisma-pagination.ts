// protocol
import { PaginationUtil } from './pagination-util.ts';
import type { PaginatedResp } from './paginated-resp.ts';

/**
 * Prisma 分页工具函数（回调形态，零 Prisma 类型依赖）
 *
 * @param modelMethod - Prisma 模型方法
 * @param page - 页码
 * @param pageSize - 每页数量
 * @param args - Prisma 查询参数
 * @returns 分页响应数据（§六.2 唯一信封）
 *
 * @example
 * ```typescript
 * const result = await paginatePrisma(
 *   (args) => prisma.user.findMany(args),
 *   1,
 *   10,
 *   { where: { status: 'active' } },
 * );
 * ```
 */
export async function paginatePrisma<T>(modelMethod: (args: any) => Promise<{ data: T[]; count: number }>, page: number, pageSize: number, args?: any): Promise<PaginatedResp<T>> {
  const skip = PaginationUtil.getSkip(page, pageSize);
  const take = pageSize;

  // 查询数据和总数
  const [data, total] = await Promise.all([
    modelMethod({
      ...args,
      skip,
      take,
    }).then((result) => {
      // 适配不同的 Prisma 返回格式
      if (Array.isArray(result)) {
        return result as T[];
      }
      return result.data as T[];
    }),
    modelMethod({
      ...args,
      select: { count: true },
    }).then((result) => {
      // 获取总数
      if (typeof result === 'number') {
        return result;
      }
      return result.count;
    }),
  ]);

  return {
    data,
    pagination: PaginationUtil.createMeta(page, pageSize, total),
  };
}

/**
 * 简化版 Prisma 分页（用于标准 findMany 和 count）
 *
 * @example
 * ```typescript
 * const result = await paginatePrismaSimple(
 *   (args) => prisma.user.findMany(args),
 *   (args) => prisma.user.count(args),
 *   1,
 *   10,
 *   { where: { status: 'active' } },
 * );
 * ```
 */
export async function paginatePrismaSimple<T>(
  findManyMethod: (args: any) => Promise<T[]>,
  countMethod: (args?: any) => Promise<number>,
  page: number,
  pageSize: number,
  findManyArgs?: any,
  countArgs?: any,
): Promise<PaginatedResp<T>> {
  const skip = PaginationUtil.getSkip(page, pageSize);
  const take = pageSize;

  const [data, total] = await Promise.all([
    findManyMethod({
      ...findManyArgs,
      skip,
      take,
    }),
    countMethod(countArgs),
  ]);

  return {
    data,
    pagination: PaginationUtil.createMeta(page, pageSize, total),
  };
}
