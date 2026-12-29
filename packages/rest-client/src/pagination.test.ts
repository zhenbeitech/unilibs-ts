import { describe, expect, it } from 'vitest';

import {
  DEFAULT_PAGE,
  DEFAULT_SIZE,
  MAX_SIZE,
  clampPage,
  clampSize,
  hasNextCursor,
  hasNextPage,
  isCountResult,
  isCursorPage,
  isPageResult,
  toProTablePagination,
} from './pagination.js';

/** R5 wire 契约锚点：{data, pagination{total,size,page,pages}}——字段名逐字（正本 §六.2） */
const PAGE_RESULT_WIRE = {
  data: [{ id: 'b' }, { id: 'a' }],
  pagination: { total: 137, size: 20, page: 2, pages: 7 },
} as const;

describe('信封类型守卫', () => {
  it('isPageResult 接受 R5 形态（page 字段）', () => {
    expect(isPageResult(PAGE_RESULT_WIRE)).toBe(true);
  });

  it('isPageResult 拒绝旧 current 形态（R5 退役）与缺件形态', () => {
    expect(isPageResult({ data: [], pagination: { total: 137, size: 20, current: 2, pages: 7 } })).toBe(false);
    expect(isPageResult({ data: null, pagination: { total: 1, size: 1, page: 1, pages: 1 } })).toBe(false);
    expect(isPageResult({ data: [], pagination: { total: 1, size: 1, page: 1 } })).toBe(false);
    expect(isPageResult({ data: [] })).toBe(false);
    expect(isPageResult(null)).toBe(false);
  });

  it('isCursorPage：next_cursor 串/显式 null 均认，键缺席不认（到底 = 显式 null，正本 §六.2）', () => {
    expect(isCursorPage({ data: [], next_cursor: 'eyJ2IjoxfQ' })).toBe(true);
    expect(isCursorPage({ data: [], next_cursor: null })).toBe(true);
    expect(isCursorPage({ data: [] })).toBe(false);
    expect(isCursorPage({ next_cursor: null })).toBe(false); // 缺 data
  });

  it('isCountResult：{"count":N}', () => {
    expect(isCountResult({ count: 42 })).toBe(true);
    expect(isCountResult({ count: 0 })).toBe(true);
    expect(isCountResult({ total: 42 })).toBe(false);
    expect(isCountResult([42])).toBe(false);
  });
});

describe('参数钳制（与服务端同口径：越界钳制不报错）', () => {
  it('clampPage：<1 → 1；非整数取整；非有限数回缺省', () => {
    expect(clampPage(2)).toBe(2);
    expect(clampPage(1)).toBe(1);
    expect(clampPage(0)).toBe(DEFAULT_PAGE);
    expect(clampPage(-3)).toBe(DEFAULT_PAGE);
    expect(clampPage(2.9)).toBe(2);
    expect(clampPage(Number.NaN)).toBe(DEFAULT_PAGE);
    expect(clampPage(Number.POSITIVE_INFINITY)).toBe(DEFAULT_PAGE);
  });

  it('clampSize：<1 → 20；>100 → 100', () => {
    expect(clampSize(50)).toBe(50);
    expect(clampSize(1)).toBe(1);
    expect(clampSize(MAX_SIZE)).toBe(MAX_SIZE);
    expect(clampSize(0)).toBe(DEFAULT_SIZE);
    expect(clampSize(200)).toBe(MAX_SIZE);
    expect(clampSize(99.9)).toBe(99);
    expect(clampSize(Number.NaN)).toBe(DEFAULT_SIZE);
  });
});

describe('派生助手（派生字段不进契约，客户端自行推导——正本 §六.1）', () => {
  it('hasNextPage：page < pages', () => {
    expect(hasNextPage(PAGE_RESULT_WIRE.pagination)).toBe(true);
    expect(hasNextPage({ total: 137, size: 20, page: 7, pages: 7 })).toBe(false);
    expect(hasNextPage({ total: 0, size: 20, page: 1, pages: 0 })).toBe(false); // 空集
  });

  it('hasNextCursor：next_cursor 显式 null = 到底', () => {
    expect(hasNextCursor({ data: [], next_cursor: 'eyJ2IjoxfQ' })).toBe(true);
    expect(hasNextCursor({ data: [], next_cursor: null })).toBe(false);
  });

  it('toProTablePagination：R5 page → ProTable current（与 utils proTableToStandardParams 互为反向）', () => {
    expect(toProTablePagination(PAGE_RESULT_WIRE.pagination)).toEqual({
      current: 2,
      pageSize: 20,
      total: 137,
    });
  });
});
