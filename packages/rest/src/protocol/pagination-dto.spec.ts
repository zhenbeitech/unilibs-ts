import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { OrderEnum } from './order-enum.ts';
import { PAGINATION } from './pagination-constants.ts';
import { parseClampedInt, PageOptionsQuery } from './page-options-query.ts';
import { PaginatedMetaResp, PaginatedResp, PaginationMetaResp } from './paginated-resp.ts';
import { PaginationUtil } from './pagination-util.ts';
import { paginatePrisma, paginatePrismaSimple } from './prisma-pagination.ts';

/**
 * DTO 类形态分页协议（REST_API_STANDARD §四.4 / §六.2）：
 * 与 Pages/parsePageQuery（函数形态）是同一协议的两种接入方式。
 * 本组锁：常量、钳制 Transform、信封元数据构造、Prisma 回调分页。
 */
describe('PAGINATION 常量（§四.4）', () => {
  it('默认与上限：page=1、size=20、max=100、参数名 page/size、total 键名', () => {
    expect(PAGINATION.DEFAULT_PAGE).toBe(1);
    expect(PAGINATION.DEFAULT_PAGE_SIZE).toBe(20);
    expect(PAGINATION.MIN_PAGE_SIZE).toBe(1);
    expect(PAGINATION.MAX_PAGE_SIZE).toBe(100);
    expect(PAGINATION.PAGE_PARAM).toBe('page');
    expect(PAGINATION.PAGE_SIZE_PARAM).toBe('size');
    expect(PAGINATION.TOTAL_KEY).toBe('total');
  });
});

describe('parseClampedInt（查询参数钳制 Transform）', () => {
  it('空串/null/undefined → undefined（视为未传，走字段默认值）', () => {
    const t = parseClampedInt(1, 100);
    expect(t({ value: '' })).toBeUndefined();
    expect(t({ value: null })).toBeUndefined();
    expect(t({ value: undefined })).toBeUndefined();
  });

  it('非数字/非整数经 Number 后透传（NaN/1.5 交 @IsInt 落 400）', () => {
    const t = parseClampedInt(1, 100);
    expect(t({ value: 'abc' })).toBeNaN();
    expect(t({ value: '1.5' })).toBe(1.5);
  });

  it('整数钳制到 [min,max]：page<1→1、size>100→100，钳制不报错', () => {
    const page = parseClampedInt(1);
    expect(page({ value: '0' })).toBe(1);
    expect(page({ value: '-5' })).toBe(1);
    expect(page({ value: '3' })).toBe(3);
    const size = parseClampedInt(1, 100);
    expect(size({ value: '0' })).toBe(1);
    expect(size({ value: '500' })).toBe(100);
    expect(size({ value: '20' })).toBe(20);
  });
});

describe('PageOptionsQuery（DTO 类绑定）', () => {
  it('未传 → 字段默认 page=1、size=20', () => {
    const q = plainToInstance(PageOptionsQuery, {});
    expect(q.page).toBe(1);
    expect(q.size).toBe(20);
  });

  it('字符串数字经 Transform 钳制：page=0→1、size=500→100', () => {
    const q = plainToInstance(PageOptionsQuery, { page: '0', size: '500' });
    expect(q.page).toBe(1);
    expect(q.size).toBe(100);
  });

  it('非整数经 Transform 落 NaN（ValidationPipe @IsInt 阶段 400）：page=abc', () => {
    const q = plainToInstance(PageOptionsQuery, { page: 'abc' });
    expect(q.page).toBeNaN();
  });

  it('sort 原始串承载；弃用双参数 orderBy/orderType 默认 desc', () => {
    const q = plainToInstance(PageOptionsQuery, { sort: '-createdAt,name' });
    expect(q.sort).toBe('-createdAt,name');
    expect(q.orderType).toBe(OrderEnum.DESC);
  });
});

describe('OrderEnum（§四.6）', () => {
  it('wire 值小写 asc/desc', () => {
    expect(OrderEnum.ASC).toBe('asc');
    expect(OrderEnum.DESC).toBe('desc');
  });
});

describe('PaginationMetaResp（信封元数据）', () => {
  it('形状 {total,size,current,pages}，pages=⌈total/size⌉', () => {
    const meta = new PaginationMetaResp({ pageOptions: { page: 2, size: 20 }, total: 137 });
    expect(meta).toEqual({ total: 137, size: 20, current: 2, pages: 7 });
  });

  it('缺省/非法输入落规范默认：current=1、size=20、total=0、pages=0', () => {
    expect(new PaginationMetaResp({ pageOptions: {}, total: 0 })).toEqual({ total: 0, size: 20, current: 1, pages: 0 });
    expect(new PaginationMetaResp({ pageOptions: { page: -1, size: 9999 }, total: NaN })).toEqual({ total: 0, size: 100, current: 1, pages: 0 });
  });

  it('PaginatedMetaResp 是 PaginationMetaResp 的弃用别名（同一实现）', () => {
    expect(PaginatedMetaResp).toBe(PaginationMetaResp);
  });
});

describe('PaginatedResp（§六.2 唯一列表信封）', () => {
  it('结构 = PageResult：{data, pagination}', () => {
    const resp = new PaginatedResp(['a', 'b'], PaginationUtil.createMeta(1, 20, 2));
    expect(resp).toEqual({ data: ['a', 'b'], pagination: { total: 2, size: 20, current: 1, pages: 1 } });
  });
});

describe('PaginationUtil', () => {
  it('createMeta：与 PaginationMetaResp 构造等价', () => {
    expect(PaginationUtil.createMeta(3, 20, 45)).toEqual({ total: 45, size: 20, current: 3, pages: 3 });
  });

  it('getSkip：1-based 偏移，page<1 安全钳 1', () => {
    expect(PaginationUtil.getSkip(1, 10)).toBe(0);
    expect(PaginationUtil.getSkip(2, 10)).toBe(10);
    expect(PaginationUtil.getSkip(0, 10)).toBe(0);
  });

  it('calcTotalPages：⌈total/size⌉，空集 0', () => {
    expect(PaginationUtil.calcTotalPages(100, 20)).toBe(5);
    expect(PaginationUtil.calcTotalPages(101, 20)).toBe(6);
    expect(PaginationUtil.calcTotalPages(0, 20)).toBe(0);
  });

  it('normalizeParams：整数钳制、非整数落默认', () => {
    expect(PaginationUtil.normalizeParams(2, 30)).toEqual({ page: 2, pageSize: 30 });
    expect(PaginationUtil.normalizeParams(0, 500)).toEqual({ page: 1, pageSize: 100 });
    expect(PaginationUtil.normalizeParams(1.5, 'x' as unknown as number)).toEqual({ page: 1, pageSize: 20 });
  });
});

describe('Prisma 回调分页', () => {
  it('paginatePrisma：skip/take 注入 + select{count} 计数 + 信封组装', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const modelMethod = (async (args: Record<string, unknown>) => {
      calls.push(args);
      if (args.select) {
        return { count: 137 };
      }
      return ['a', 'b'];
    }) as unknown as (args: any) => Promise<{ data: string[]; count: number }>;
    const resp = await paginatePrisma(modelMethod, 2, 20, { where: { status: 'active' } });
    expect(resp).toEqual({ data: ['a', 'b'], pagination: { total: 137, size: 20, current: 2, pages: 7 } });
    expect(calls[0]).toMatchObject({ where: { status: 'active' }, skip: 20, take: 20 });
    expect(calls[1]).toMatchObject({ where: { status: 'active' }, select: { count: true } });
  });

  it('paginatePrisma：数据分支适配数组返回、计数分支适配数字返回', async () => {
    const dualModel = (async (args: Record<string, unknown>) => (args.select ? 5 : ['x'])) as unknown as (args: any) => Promise<{ data: string[]; count: number }>;
    const resp = await paginatePrisma(dualModel, 1, 20);
    expect(resp.data).toEqual(['x']);
    expect(resp.pagination.total).toBe(5);
  });

  it('paginatePrismaSimple：findMany/count 分离回调 + 信封组装', async () => {
    const findMany = async (args: Record<string, unknown>) => {
      expect(args).toMatchObject({ skip: 20, take: 20 });
      return ['a', 'b', 'c'];
    };
    const count = async (args?: Record<string, unknown>) => {
      expect(args).toBeUndefined();
      return 43;
    };
    const resp = await paginatePrismaSimple(findMany, count, 2, 20);
    expect(resp).toEqual({ data: ['a', 'b', 'c'], pagination: { total: 43, size: 20, current: 2, pages: 3 } });
  });
});
