import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { parsePageQuery } from './page-query.ts';

/**
 * parsePageQuery（REST_API_STANDARD §四）：
 * page 1-based 默认 1（<1 钳 1、非整数 400）；size 默认 20（>100 钳 100 不报错、非整数 400）；
 * sort 逗号分隔多字段、- 前缀降序；q/filter 空白视为未传。
 */
function expectBadRequest(fn: () => unknown, msg: string): void {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(BadRequestException);
  expect((caught as Error).message).toBe(msg);
}

describe('parsePageQuery.page/size 钳制', () => {
  it('缺省 → page=1, size=20', () => {
    expect(parsePageQuery({})).toEqual({ page: 1, size: 20 });
  });

  it('page<1 钳到 1（0 / 负数）', () => {
    expect(parsePageQuery({ page: '0' }).page).toBe(1);
    expect(parsePageQuery({ page: '-3' }).page).toBe(1);
  });

  it('page 非整数 → 400（小数、非数字、空字符串外内容）', () => {
    expectBadRequest(() => parsePageQuery({ page: '1.5' }), 'page 需为整数');
    expectBadRequest(() => parsePageQuery({ page: 'abc' }), 'page 需为整数');
    expectBadRequest(() => parsePageQuery({ page: '1e2' }), 'page 需为整数');
  });

  it('size>100 钳到 100 不报错；size<1 钳到 1', () => {
    expect(parsePageQuery({ size: '100' }).size).toBe(100);
    expect(parsePageQuery({ size: '200' }).size).toBe(100);
    expect(parsePageQuery({ size: '9999' }).size).toBe(100);
    expect(parsePageQuery({ size: '0' }).size).toBe(1);
    expect(parsePageQuery({ size: '-5' }).size).toBe(1);
  });

  it('size 非整数 → 400', () => {
    expectBadRequest(() => parsePageQuery({ size: '20.5' }), 'size 需为整数');
    expectBadRequest(() => parsePageQuery({ size: 'twenty' }), 'size 需为整数');
  });

  it('数组值取首值（express 重复参数形态）；前后空白容忍；空串视为未传', () => {
    expect(parsePageQuery({ page: ['2', '9'], size: ['50'] })).toEqual({ page: 2, size: 50 });
    expect(parsePageQuery({ page: ' 3 ' }).page).toBe(3);
    expect(parsePageQuery({ page: '' })).toEqual({ page: 1, size: 20 });
    expect(parsePageQuery({ page: 2, size: 50 })).toEqual({ page: 2, size: 50 });
  });
});

describe('parsePageQuery.sort', () => {
  it('逗号分隔多字段，- 前缀降序', () => {
    expect(parsePageQuery({ sort: '-created_at,name' }).sort).toEqual([
      { field: 'created_at', direction: 'desc' },
      { field: 'name', direction: 'asc' },
    ]);
  });

  it('空白 / 纯逗号 / 空段 → 未传', () => {
    expect(parsePageQuery({ sort: '' }).sort).toBeUndefined();
    expect(parsePageQuery({ sort: ' , , ' }).sort).toBeUndefined();
    expect(parsePageQuery({}).sort).toBeUndefined();
  });

  it('带空白的段被 trim，字段保留原样（白名单由资源 adapter 校验）', () => {
    expect(parsePageQuery({ sort: ' profile.city ' }).sort).toEqual([{ field: 'profile.city', direction: 'asc' }]);
  });
});

describe('parsePageQuery.q / filter', () => {
  it('空白视为未传；非空白 trim 后保留', () => {
    expect(parsePageQuery({ q: '   ' }).q).toBeUndefined();
    expect(parsePageQuery({ filter: ' ' }).filter).toBeUndefined();
    expect(parsePageQuery({ q: ' 张三 ' }).q).toBe('张三');
    expect(parsePageQuery({ filter: 'status==active' }).filter).toBe('status==active');
  });

  it('q 与 filter 可组合，且各字段独立缺省', () => {
    const parsed = parsePageQuery({ q: 'acme', filter: 'status==active' });
    expect(parsed.q).toBe('acme');
    expect(parsed.filter).toBe('status==active');
    expect(parsed.sort).toBeUndefined();
  });
});
