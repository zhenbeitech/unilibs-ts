import { describe, expect, it } from 'vitest';
import { CursorPage, CursorPages } from './cursor-page.ts';

/**
 * cursor 信封（REST_API_STANDARD §四.5）：
 * 唯一形态 {data, next_cursor}；next_cursor=null 显式到底（非键缺席）；
 * 不承诺 total、cursor 不透明禁止解析。
 */
describe('CursorPages 信封形状', () => {
  it('of（hasMore=true）：{data, next_cursor=尾条游标}', () => {
    expect(CursorPages.of(['a', 'b'], true, 'cursor-xyz')).toEqual({ data: ['a', 'b'], next_cursor: 'cursor-xyz' });
  });

  it('of（hasMore=false）：显式 null 到底，不是键缺席', () => {
    const page = CursorPages.of(['a'], false, 'cursor-xyz');
    expect(page).toEqual({ data: ['a'], next_cursor: null });
    expect('next_cursor' in page).toBe(true);
  });

  it('of（hasMore=true 但尾条游标缺失）：防御性落 null', () => {
    expect(CursorPages.of([], true, undefined)).toEqual({ data: [], next_cursor: null });
    expect(CursorPages.of([], true, null)).toEqual({ data: [], next_cursor: null });
  });

  it('wrap：null/undefined 归一为显式 null', () => {
    expect(CursorPages.wrap(['a'], 'c1')).toEqual({ data: ['a'], next_cursor: 'c1' });
    expect(CursorPages.wrap(['a'], undefined)).toEqual({ data: ['a'], next_cursor: null });
    expect(CursorPages.wrap(['a'], null)).toEqual({ data: ['a'], next_cursor: null });
  });

  it('hasMore：非空串才算有下页（null/空串到底）', () => {
    expect(CursorPages.hasMore({ data: [], next_cursor: 'c1' })).toBe(true);
    expect(CursorPages.hasMore({ data: [], next_cursor: null })).toBe(false);
    expect(CursorPages.hasMore({ data: [], next_cursor: '' })).toBe(false);
  });

  it('键为 snake_case：snakify 拦截器幂等直通（编译期键名即 wire 形态）', () => {
    const page: CursorPage<unknown> = { data: [1], next_cursor: null };
    expect(Object.keys(page).sort()).toEqual(['data', 'next_cursor']);
  });
});
