import { describe, expect, it } from 'vitest';

import {
  parseQueryString,
  toQueryString,
  transformRequest,
  transformRequestWithSchema,
  transformResponse,
  transformResponseWithSchema,
} from './transformers.js';

describe('snake↔camel 转换（后端 snake_case 契约）', () => {
  it('响应 snake_case → camelCase（含嵌套与数组）', () => {
    const backend = {
      total: 2,
      page: 1,
      size: 20,
      list: [
        { id: 1, corp_name: 'ACME', primary_follower_id: null, labels: [{ label_id: 3, label_type: 'WECOM' }] },
      ],
    };
    const result = transformResponse(backend);
    expect(result).toEqual({
      total: 2,
      page: 1,
      size: 20,
      list: [{ id: 1, corpName: 'ACME', primaryFollowerId: null, labels: [{ labelId: 3, labelType: 'WECOM' }] }],
    });
  });

  it('请求 camelCase → snake_case（含嵌套）', () => {
    const req = { corpId: 'ww1', callbackToken: 't', msgauditEnabled: true, nested: { optionLabel: 'a' } };
    expect(transformRequest(req)).toEqual({
      corp_id: 'ww1',
      callback_token: 't',
      msgaudit_enabled: true,
      nested: { option_label: 'a' },
    });
  });

  it('非对象透传', () => {
    expect(transformResponse(42 as never)).toBe(42);
    expect(transformRequest('str' as never)).toBe('str');
  });

  it('顶层 null/undefined 透传（typeof null === "object" 不得落进 Object.keys）', () => {
    expect(transformResponse(null as never)).toBeNull();
    expect(transformResponse(undefined as never)).toBeUndefined();
    expect(transformRequest(null as never)).toBeNull();
    expect(transformRequest(undefined as never)).toBeUndefined();
  });

  it('Hybrid Object 只转换固定属性，保留动态 Attribute key', () => {
    const schema = {
      kind: 'object' as const,
      properties: {
        uuid: { kind: 'value' as const },
        phone_number: { kind: 'value' as const },
        attributes: { kind: 'record' as const, values: 'preserve' as const },
      },
      additionalProperties: 'preserve' as const,
    };
    const wire = {
      uuid: 'customer-1',
      phone_number: '13800000000',
      customer_level: 'vip',
      attributes: { id_card: 'masked', 'c06982d4-ebd3-58bc-a6b4-3ea465ceb148': 'value' },
    };

    expect(transformResponseWithSchema(wire, schema)).toEqual({
      uuid: 'customer-1',
      phoneNumber: '13800000000',
      customer_level: 'vip',
      attributes: { id_card: 'masked', 'c06982d4-ebd3-58bc-a6b4-3ea465ceb148': 'value' },
    });
    expect(transformRequestWithSchema(transformResponseWithSchema(wire, schema), schema)).toEqual(wire);
  });

  it('拒绝两个 wire 属性映射到同一个 DTO 属性', () => {
    const schema = {
      kind: 'object' as const,
      properties: { phone_number: { kind: 'value' as const } },
      additionalProperties: 'preserve' as const,
    };

    expect(() => transformResponseWithSchema({ phone_number: 'a', phoneNumber: 'b' }, schema))
      .toThrow('Transform schema key collision: phoneNumber');
  });
});

describe('toQueryString（weapp 安全，禁 URLSearchParams）', () => {
  it('基础编码 + camelCase 映射', () => {
    expect(toQueryString({ page: 1, pageSize: 10, keyword: 'test' })).toBe('page=1&page_size=10&keyword=test');
  });

  it('空值剔除与数组展开', () => {
    expect(toQueryString({ page: 1, filter: null, tag: ['a', 'b'] })).toBe('page=1&tag=a&tag=b');
  });

  it('值与键做 URI 编码（中文/特殊字符）', () => {
    const qs = toQueryString({ enterpriseUuid: '01a0', keyword: '热门 推荐&更多' });
    expect(qs).toBe('enterpriseUuid=01a0&keyword=%E7%83%AD%E9%97%A8%20%E6%8E%A8%E8%8D%90%26%E6%9B%B4%E5%A4%9A');
  });

  it('parseQueryString 往返一致', () => {
    expect(parseQueryString(toQueryString({ a: 1, keyword: 'x y' }))).toEqual({ a: '1', keyword: 'x y' });
  });
});
