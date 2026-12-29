import { describe, expect, it } from 'vitest';

import { buildRsqlFilter, buildRsqlSort, camelToSnake, proTableRequestToStandardParams, proTableToStandardParams } from './rsql.js';

describe('buildRsqlFilter', () => {
  it('returns undefined for empty condition array', () => {
    expect(buildRsqlFilter([])).toBeUndefined();
  });

  it('returns undefined when all conditions have empty values', () => {
    expect(
      buildRsqlFilter([
        { selector: 'status', op: 'eq', value: null },
        { selector: 'category', op: 'eq', value: '' },
        { selector: 'level', op: 'in', value: [] },
      ]),
    ).toBeUndefined();
  });

  it('builds single eq condition with numeric value', () => {
    expect(buildRsqlFilter([{ selector: 'status', op: 'eq', value: 1 }])).toBe('status==1');
  });

  it('builds eq with boolean value', () => {
    expect(buildRsqlFilter([{ selector: 'is_builtin', op: 'eq', value: true }])).toBe('is_builtin==true');
  });

  it('joins multiple conditions with ; (AND-only)', () => {
    expect(
      buildRsqlFilter([
        { selector: 'status', op: 'eq', value: 1 },
        { selector: 'created_at', op: 'ge', value: '2026-01-01T00:00:00' },
      ]),
    ).toBe('status==1;created_at=ge=2026-01-01T00:00:00');
  });

  it('supports all comparison operators', () => {
    expect(buildRsqlFilter([{ selector: 'a', op: 'ne', value: 1 }])).toBe('a!=1');
    expect(buildRsqlFilter([{ selector: 'a', op: 'gt', value: 1 }])).toBe('a=gt=1');
    expect(buildRsqlFilter([{ selector: 'a', op: 'ge', value: 1 }])).toBe('a=ge=1');
    expect(buildRsqlFilter([{ selector: 'a', op: 'lt', value: 1 }])).toBe('a=lt=1');
    expect(buildRsqlFilter([{ selector: 'a', op: 'le', value: 1 }])).toBe('a=le=1');
  });

  it('builds in/out with array values', () => {
    expect(
      buildRsqlFilter([{ selector: 'member_type', op: 'in', value: ['employee', 'guest'] }]),
    ).toBe('member_type=in=(employee,guest)');
    expect(buildRsqlFilter([{ selector: 'status', op: 'out', value: [0, 2] }])).toBe('status=out=(0,2)');
  });

  it('passes contains values through raw (escaping is server-side)', () => {
    expect(buildRsqlFilter([{ selector: 'name', op: 'contains', value: '张三' }])).toBe('name==*张三*');
    expect(buildRsqlFilter([{ selector: 'name', op: 'contains', value: '50%_off' }])).toBe('name==*50%_off*');
    expect(buildRsqlFilter([{ selector: 'name', op: 'contains', value: 'a&b' }])).toBe('name==*a&b*');
    expect(buildRsqlFilter([{ selector: 'created_at', op: 'contains', value: 'a.b:c@d/e' }])).toBe(
      'created_at==*a.b:c@d/e*',
    );
  });

  it('rejects contains values that would break parsing or inject AND conditions', () => {
    // `;` 可注入第二个 AND 条件（rsql-parser 实测 `label==*a;state==0` 解析为两个条件）
    expect(() => buildRsqlFilter([{ selector: 'label', op: 'contains', value: 'a;state==0' }])).toThrow(TypeError);
    // 其余不安全字符：空格、=、,、(、)、<、>、!、"、'、*
    for (const unsafe of ['a b', 'a=b', 'a,b', 'a(b', 'a)b', 'a<b', 'a>b', 'a!b', 'a"b', "a'b", 'a*b']) {
      expect(() => buildRsqlFilter([{ selector: 'name', op: 'contains', value: unsafe }])).toThrow(TypeError);
    }
  });

  it('rejects contains values with a message naming the selector and restriction', () => {
    expect(() => buildRsqlFilter([{ selector: 'label', op: 'contains', value: 'a;state==0' }])).toThrowError(
      /contains value for "label" cannot be expressed in backend RSQL contains syntax/,
    );
  });

  it('quotes string values containing reserved characters', () => {
    expect(buildRsqlFilter([{ selector: 'name', op: 'eq', value: 'a b' }])).toBe('name=="a b"');
    expect(buildRsqlFilter([{ selector: 'name', op: 'eq', value: 'a"b' }])).toBe("name=='a\"b'");
  });

  it('rejects values containing both quote styles (not expressable in RSQL)', () => {
    expect(() => buildRsqlFilter([{ selector: 'name', op: 'eq', value: 'a"b\'c' }])).toThrow(TypeError);
    expect(() =>
      buildRsqlFilter([{ selector: 'member_type', op: 'in', value: ['ok', 'a"b\'c'] }]),
    ).toThrowError(/cannot be quoted in RSQL/);
  });

  it('skips conditions with nullish or empty string values', () => {
    expect(
      buildRsqlFilter([
        { selector: 'status', op: 'eq', value: 1 },
        { selector: 'keyword', op: 'eq', value: undefined },
      ]),
    ).toBe('status==1');
  });
});

describe('buildRsqlFilter 标准算子名与 OR 分组', () => {
  it('ne 生成 != （neq 已移除，类型层即报错）', () => {
    expect(buildRsqlFilter([{ selector: 'status', op: 'ne', value: 'deleted' }])).toBe('status!=deleted');
  });

  it('AND 语义不变：扁平条件以 ; 连接', () => {
    expect(
      buildRsqlFilter([
        { selector: 'status', op: 'eq', value: 1 },
        { selector: 'member_type', op: 'in', value: ['employee', 'guest'] },
      ]),
    ).toBe('status==1;member_type=in=(employee,guest)');
  });

  it('OR 组：组内 , 连接', () => {
    expect(
      buildRsqlFilter([
        {
          or: [
            { selector: 'stage', op: 'eq', value: 'FOLLOWING' },
            { selector: 'stage', op: 'eq', value: 'LATENT' },
          ],
        },
      ]),
    ).toBe('stage==FOLLOWING,stage==LATENT');
  });

  it('OR 组与扁平条件混排：组间/与扁平条件间 ; 连接', () => {
    expect(
      buildRsqlFilter([
        { selector: 'city', op: 'eq', value: '上海' },
        {
          or: [
            { selector: 'stage', op: 'eq', value: 'FOLLOWING' },
            { selector: 'stage', op: 'eq', value: 'LATENT' },
          ],
        },
        { selector: 'price', op: 'lt', value: 500 },
      ]),
    ).toBe('city==上海;(stage==FOLLOWING,stage==LATENT);price=lt=500');
  });

  it('组内 contains 沿用注入拒绝集', () => {
    expect(() =>
      buildRsqlFilter([
        { or: [{ selector: 'name', op: 'contains', value: 'a;b' }] },
      ]),
    ).toThrow(TypeError);
  });

  it('空值条件与空组均跳过；全空返回 undefined', () => {
    expect(
      buildRsqlFilter([{ selector: 'a', op: 'eq', value: '' }, { or: [] }, { selector: 'b', op: 'eq', value: 1 }]),
    ).toBe('b==1');
    expect(buildRsqlFilter([{ or: [] }, { selector: 'a', op: 'eq', value: '' }])).toBeUndefined();
  });
});

describe('buildRsqlSort', () => {
  it('returns undefined for empty input', () => {
    expect(buildRsqlSort([])).toBeUndefined();
  });

  it('builds sort string with desc prefix', () => {
    expect(buildRsqlSort([{ field: 'created_at' }, { field: 'name', order: 'desc' }])).toBe('created_at,-name');
  });

  it('accepts plain string array as ascending', () => {
    expect(buildRsqlSort(['created_at', 'name'])).toBe('created_at,name');
  });

  it('skips empty field names', () => {
    expect(buildRsqlSort([{ field: '' }, { field: 'name' }])).toBe('name');
  });
});

describe('proTableToStandardParams', () => {
  it('maps pagination with defaults', () => {
    expect(proTableToStandardParams({})).toEqual({ page: 1, size: 20 });
  });

  it('maps current/pageSize to page/size', () => {
    expect(proTableToStandardParams({ current: 3, pageSize: 50 })).toEqual({ page: 3, size: 50 });
  });

  it('maps descend sorter to -field', () => {
    expect(
      proTableToStandardParams({ current: 1, pageSize: 20 }, { field: 'created_at', order: 'descend' }),
    ).toEqual({ page: 1, size: 20, sort: '-created_at' });
  });

  it('maps ascend sorter to field', () => {
    expect(proTableToStandardParams({ current: 1, pageSize: 20 }, { field: 'name', order: 'ascend' })).toEqual({
      page: 1,
      size: 20,
      sort: 'name',
    });
  });

  it('omits sort when sorter has no order', () => {
    expect(proTableToStandardParams({ current: 1, pageSize: 20 }, { field: 'name' })).toEqual({
      page: 1,
      size: 20,
    });
  });

  it('supports array field from sorter', () => {
    expect(
      proTableToStandardParams({ current: 1, pageSize: 20 }, { field: ['user', 'name'], order: 'descend' }),
    ).toEqual({ page: 1, size: 20, sort: '-user.name' });
  });

  it('converts camelCase dataIndex to snake_case selector', () => {
    expect(
      proTableToStandardParams({ current: 1, pageSize: 20 }, { field: 'createdAt', order: 'ascend' }),
    ).toEqual({ page: 1, size: 20, sort: 'created_at' });
    expect(
      proTableToStandardParams({ current: 1, pageSize: 20 }, { field: 'lastTriggeredAt', order: 'descend' }),
    ).toEqual({ page: 1, size: 20, sort: '-last_triggered_at' });
  });
});

describe('camelToSnake', () => {
  it('converts camelCase to snake_case', () => {
    expect(camelToSnake('createdAt')).toBe('created_at');
    expect(camelToSnake('configKey')).toBe('config_key');
    expect(camelToSnake('lastTriggeredAt')).toBe('last_triggered_at');
  });

  it('keeps snake_case and dotted paths intact', () => {
    expect(camelToSnake('created_at')).toBe('created_at');
    expect(camelToSnake('name')).toBe('name');
    expect(camelToSnake('user.name')).toBe('user.name');
    expect(camelToSnake('user.profile.displayName')).toBe('user.profile.display_name');
  });
});

describe('proTableRequestToStandardParams', () => {
  it('converts request-mode sort record to rsql sort', () => {
    expect(proTableRequestToStandardParams({ current: 1, pageSize: 10 }, { createdAt: 'descend' })).toEqual({
      page: 1,
      size: 10,
      sort: '-created_at',
    });
    expect(proTableRequestToStandardParams({ current: 2, pageSize: 10 }, { name: 'ascend' })).toEqual({
      page: 2,
      size: 10,
      sort: 'name',
    });
  });

  it('returns no sort for empty or non-order records', () => {
    expect(proTableRequestToStandardParams({ current: 1, pageSize: 10 })).toEqual({ page: 1, size: 10 });
    expect(proTableRequestToStandardParams({ current: 1, pageSize: 10 }, {})).toEqual({ page: 1, size: 10 });
    expect(proTableRequestToStandardParams({ current: 1, pageSize: 10 }, { name: undefined })).toEqual({
      page: 1,
      size: 10,
    });
  });
});
