import { describe, expect, it } from 'vitest';

import {
  buildListQuery,
  buildRsqlFilter,
  buildRsqlSort,
  camelToSnake,
  proTableRequestToStandardParams,
  proTableToStandardParams,
} from './query.js';

describe('buildListQuery', () => {
  it('整组装配：q + 条件数组 filter + 字段数组 sort + page/size', () => {
    expect(
      buildListQuery({
        q: '张三',
        filter: [{ selector: 'stage', op: 'eq', value: 'FOLLOWING' }],
        page: 2,
        size: 20,
        sort: [{ field: 'created_at', order: 'desc' }],
      }),
    ).toEqual({ q: '张三', filter: 'stage==FOLLOWING', page: '2', size: '20', sort: '-created_at' });
  });

  it('page/size 恒出现且按服务端口径钳制', () => {
    expect(buildListQuery({ page: 0, size: 200 })).toEqual({ page: '1', size: '100' });
    expect(buildListQuery({})).toEqual({ page: '1', size: '20' });
  });

  it('无有效值的 q/filter/sort 省略（后端空白视为未传）', () => {
    expect(buildListQuery({ q: '   ', filter: [], sort: [] })).toEqual({ page: '1', size: '20' });
    expect(buildListQuery({ q: undefined, filter: [{ selector: 'stage', op: 'eq', value: '' }] })).toEqual({
      page: '1',
      size: '20',
    });
  });

  it('预构造串原样透传（首尾空白剥除）', () => {
    expect(
      buildListQuery({ filter: 'city==上海;stage==FOLLOWING ', sort: ' created_at,-name ', page: 3, size: 50 }),
    ).toEqual({ filter: 'city==上海;stage==FOLLOWING', sort: 'created_at,-name', page: '3', size: '50' });
  });

  it('OR 组条件数组走 buildRsqlFilter 全语义（组内 `,`、组间 `;` + 括号包裹）', () => {
    expect(
      buildListQuery({
        filter: [
          { selector: 'city', op: 'eq', value: '上海' },
          { or: [{ selector: 'stage', op: 'eq', value: 'FOLLOWING' }, { selector: 'stage', op: 'eq', value: 'SIGNED' }] },
        ],
      }),
    ).toEqual({ page: '1', size: '20', filter: 'city==上海;(stage==FOLLOWING,stage==SIGNED)' });
  });
});

describe('utils rsql 构造面聚合出口', () => {
  it('re-export 可用：构造/排序/命名映射/ProTable 桥各调用一次', () => {
    expect(buildRsqlFilter([{ selector: 'status', op: 'eq', value: 1 }])).toBe('status==1');
    expect(buildRsqlSort([{ field: 'created_at' }, { field: 'name', order: 'desc' }])).toBe('created_at,-name');
    expect(camelToSnake('createdAt')).toBe('created_at');
    expect(proTableToStandardParams({ current: 2, pageSize: 20 }, { field: 'createdAt', order: 'descend' })).toEqual({
      page: 2,
      size: 20,
      sort: '-created_at',
    });
    expect(proTableRequestToStandardParams({ current: 1, pageSize: 10 }, { createdAt: 'descend' })).toEqual({
      page: 1,
      size: 10,
      sort: '-created_at',
    });
  });
});
