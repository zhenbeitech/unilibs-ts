import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, Pages } from './page-result.ts';

/**
 * Pages 门面 / PageResult 信封（REST_API_STANDARD §四.4 / §六.2）：
 * 信封形状全局唯一 {data, pagination:{total,size,current,pages}}，pages=⌈total/size⌉；
 * 构造同时覆盖「内存切片」（slice）与「SQL 级分页 / 全量包裹」（of / all）两种用法。
 */
describe('Pages 信封形状', () => {
  it('of（SQL 级分页）：信封形状精确匹配，pages=⌈total/size⌉', () => {
    expect(Pages.of(['a', 'b'], 137, 2, 20)).toEqual({ data: ['a', 'b'], pagination: { total: 137, size: 20, current: 2, pages: 7 } });
  });

  it('of：整除页数与空集页数', () => {
    expect(Pages.of([], 100, 1, 20).pagination.pages).toBe(5);
    expect(Pages.of([], 0, 3, 20).pagination).toEqual({ total: 0, size: 20, current: 3, pages: 0 });
  });

  it('slice（内存切片）：第 3 页切出剩余 5 条，total=45 不变', () => {
    const all = Array.from({ length: 45 }, (_, i) => i);
    const page = Pages.slice(all, 3, 20);
    expect(page.data).toHaveLength(5);
    expect(page.data[0]).toBe(40);
    expect(page.pagination).toEqual({ total: 45, size: 20, current: 3, pages: 3 });
    // 不改输入数组
    expect(all).toHaveLength(45);
  });

  it('slice：页码超出范围 → 空数据但 total 保留', () => {
    const page = Pages.slice([1, 2, 3], 9, 20);
    expect(page.data).toEqual([]);
    expect(page.pagination.total).toBe(3);
  });

  it('all（全量包裹）：total=len, current=1, size=len', () => {
    const wrapped = Pages.all(['x', 'y', 'z']);
    expect(wrapped).toEqual({ data: ['x', 'y', 'z'], pagination: { total: 3, size: 3, current: 1, pages: 1 } });
  });

  it('all：空集 → size=0、pages=0，不产生 NaN', () => {
    const wrapped = Pages.all([]);
    expect(wrapped).toEqual({ data: [], pagination: { total: 0, size: 0, current: 1, pages: 0 } });
    expect(JSON.parse(JSON.stringify(wrapped.pagination))).not.toContain(null);
  });

  it('empty：{data:[], total:0, pages:0}', () => {
    expect(Pages.empty(2, 20)).toEqual({ data: [], pagination: { total: 0, size: 20, current: 2, pages: 0 } });
  });
});

describe('Pages 钳制', () => {
  it('clampPage：非整数 400，<1 钳到 1', () => {
    expect(Pages.clampPage(1)).toBe(1);
    expect(Pages.clampPage(0)).toBe(1);
    expect(Pages.clampPage(-5)).toBe(1);
    expect(() => Pages.clampPage(1.5)).toThrow(BadRequestException);
    expect(() => Pages.clampPage(Number.NaN)).toThrow(BadRequestException);
  });

  it('clampSize：非整数 400；<1 钳 1；>100 钳 100 不报错', () => {
    expect(Pages.clampSize(20)).toBe(20);
    expect(Pages.clampSize(0)).toBe(1);
    expect(Pages.clampSize(-1)).toBe(1);
    expect(Pages.clampSize(MAX_PAGE_SIZE)).toBe(100);
    expect(Pages.clampSize(101)).toBe(100);
    expect(Pages.clampSize(9999)).toBe(100);
    expect(() => Pages.clampSize(2.5)).toThrow(BadRequestException);
  });

  it('toSkipTake：page=3,size=20 → skip=40,take=20', () => {
    expect(Pages.toSkipTake(3, 20)).toEqual({ skip: 40, take: 20 });
    expect(Pages.toSkipTake(1, 15)).toEqual({ skip: 0, take: 15 });
  });

  it('默认常量对齐规范 §四.4：page=1、size=20、上限 100', () => {
    expect(DEFAULT_PAGE).toBe(1);
    expect(DEFAULT_PAGE_SIZE).toBe(20);
    expect(MAX_PAGE_SIZE).toBe(100);
  });
});
