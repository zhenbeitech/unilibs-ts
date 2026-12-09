import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { parseCursorQuery } from './cursor-query.ts';

describe('parseCursorQuery（REST_API_STANDARD §四.5）', () => {
  it('缺省 limit=20，cursor 可选', () => {
    expect(parseCursorQuery({})).toEqual({ limit: 20 });
    expect(parseCursorQuery({ cursor: 'b64opaque' })).toEqual({ limit: 20, cursor: 'b64opaque' });
  });

  it('limit 钳制：>100 → 100，<1 → 20，不报错', () => {
    expect(parseCursorQuery({ limit: '500' }).limit).toBe(100);
    expect(parseCursorQuery({ limit: '0' }).limit).toBe(20);
    expect(parseCursorQuery({ limit: '50' }).limit).toBe(50);
  });

  it('limit 非整数 → 400', () => {
    expect(() => parseCursorQuery({ limit: 'abc' })).toThrow(BadRequestException);
    expect(() => parseCursorQuery({ limit: '1.5' })).toThrow(BadRequestException);
  });

  it('空白 cursor / 空 limit 串视为未传', () => {
    expect(parseCursorQuery({ cursor: '   ', limit: '' })).toEqual({ limit: 20 });
  });
});
