import { describe, expect, it } from 'vitest';
import { parseFlexTime } from './flex-time.ts';
import { newUuid } from './uuid.ts';
import { SnowflakeIdGenerator } from './snowflake.ts';
import { transformBigIntToString } from './bigint-safe.ts';

describe('parseFlexTime（§五.4 宽松 ISO-8601）', () => {
  it('RFC3339 带偏移：按原时区解析', () => {
    expect(parseFlexTime('2026-10-06T10:00:00+08:00')?.toISOString()).toBe('2026-10-06T02:00:00.000Z');
    expect(parseFlexTime('2026-10-06T02:00:00Z')?.toISOString()).toBe('2026-10-06T02:00:00.000Z');
    expect(parseFlexTime('2026-10-06T02:00:00.123Z')?.toISOString()).toBe('2026-10-06T02:00:00.123Z');
  });

  it('无时区日期时间与纯日期：按本地时区解析（纯日期为当日零点）', () => {
    const naive = parseFlexTime('2026-10-06T10:00:00');
    expect(naive).toBeInstanceOf(Date);
    expect(naive?.getFullYear()).toBe(2026);
    const dateOnly = parseFlexTime('2026-10-06');
    expect(dateOnly?.getHours()).toBe(0);
    expect(dateOnly?.getMinutes()).toBe(0);
  });

  it('非法形态 → null（上层落 400），Date 直通', () => {
    expect(parseFlexTime('not-a-date')).toBeNull();
    expect(parseFlexTime('1760000000')).toBeNull();
    expect(parseFlexTime('2026/10/06')).toBeNull();
    expect(parseFlexTime(1760000000)).toBeNull();
    expect(parseFlexTime('')).toBeNull();
    expect(parseFlexTime(new Date('2026-10-06T00:00:00Z'))).toBeInstanceOf(Date);
    expect(parseFlexTime(new Date('invalid'))).toBeNull();
  });
});

describe('newUuid（§二.3）', () => {
  it('36 位 v4 形态且不重复', () => {
    const a = newUuid();
    const b = newUuid();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a).not.toBe(b);
  });
});

describe('SnowflakeIdGenerator', () => {
  it('单调递增且不重复；BigInt 形态', () => {
    const gen = new SnowflakeIdGenerator({ workerId: 1, now: () => 1760000000000 });
    const ids = [gen.nextId(), gen.nextId(), gen.nextId()];
    expect(ids[0]).toBeLessThan(ids[1]);
    expect(ids[1]).toBeLessThan(ids[2]);
    expect(new Set(ids.map((x) => x.toString())).size).toBe(3);
  });

  it('同毫秒序列耗尽自旋到下一毫秒（注入步进时钟，4096/毫秒序列翻页）', () => {
    let t = 1760000000000;
    const gen = new SnowflakeIdGenerator({ workerId: 1, now: () => t++ });
    const many = Array.from({ length: 4100 }, () => gen.nextId());
    expect(new Set(many.map((x) => x.toString())).size).toBe(many.length);
    expect(t).toBeGreaterThan(1760000000000);
  });
});

describe('transformBigIntToString（BigInt 安全序列化）', () => {
  it('BigInt → 字符串；带 uuid 行的 id 映射为 uuid；其余 BigInt 字段删除', () => {
    const out = transformBigIntToString({
      uuid: 'u-1',
      id: 42n,
      tenantId: 7n,
      nested: [{ uuid: 'u-2', id: 1n, keep: 'x' }],
    });
    expect(out).toEqual({ uuid: 'u-1', id: 'u-1', nested: [{ uuid: 'u-2', id: 'u-2', keep: 'x' }] });
  });
});
