import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { parseRsql } from '@zhenbei/unilibs-rest';
import { rsqlToPrismaWhere } from './rsql-prisma.ts';
import type { RsqlPrismaAdapter, RsqlFieldMapper } from './rsql-prisma.ts';
import type { RsqlWhitelist } from '@zhenbei/unilibs-rest';

/**
 * RSQL → Prisma where 转译：每资源 adapter 接入模式（REST_API_STANDARD §四.2）。
 * 值以参数形式进 where 片段，禁止拼接查询文本。
 */
const WHITELIST: RsqlWhitelist = {
  selectors: {
    status: { operators: ['eq', 'ne', 'in', 'out'] },
    name: { operators: ['eq', 'contains'] },
    level: { operators: ['in', 'out'] },
    amount: { operators: ['gt', 'ge', 'lt', 'le', 'eq'] },
  },
};

const eqMapper: RsqlFieldMapper = (cmp) => ({ status: cmp.values[0] });

const demoAdapter: RsqlPrismaAdapter = {
  fields: {
    status: eqMapper,
    name: (cmp) => (cmp.operator === 'contains' ? { name: { contains: cmp.values[0] } } : { name: cmp.values[0] }),
    level: (cmp) => ({ level: { [cmp.operator === 'in' ? 'in' : 'notIn']: cmp.values } }),
    amount: (cmp) => (cmp.operator === 'eq' ? { amount: Number(cmp.values[0]) } : { amount: { [cmp.operator]: Number(cmp.values[0]) } }),
  },
};

function where(filter: string): Record<string, unknown> {
  return rsqlToPrismaWhere(parseRsql(filter, WHITELIST), demoAdapter);
}

describe('rsqlToPrismaWhere', () => {
  it('单比较条件直接映射，不包 AND/OR', () => {
    expect(where('status==active')).toEqual({ status: 'active' });
  });

  it('contains（==*x* 归一）→ Prisma contains', () => {
    expect(where('name==*acme*')).toEqual({ name: { contains: 'acme' } });
  });

  it('AND / OR 嵌套编译', () => {
    expect(where('(status==active,name==*acme*);amount=gt=100')).toEqual({
      AND: [{ OR: [{ status: 'active' }, { name: { contains: 'acme' } }] }, { amount: { gt: 100 } }],
    });
  });

  it('in/out → in/notIn；值保持字符串数组（参数化）', () => {
    expect(where('level=in=(1,2)')).toEqual({ level: { in: ['1', '2'] } });
    expect(where('level=out=(1,2)')).toEqual({ level: { notIn: ['1', '2'] } });
  });

  it('数值转换是 mapper 职责：amount=le=50 → 数值 50', () => {
    expect(where('amount=le=50')).toEqual({ amount: { le: 50 } });
  });

  it('单子节点组透传：() 包一层不产生 {AND:[x]} 冗余', () => {
    expect(where('(status==active)')).toEqual({ status: 'active' });
  });

  it('adapter 未登记 selector（白名单已拦，此处双保险）→ 400', () => {
    expect(() => rsqlToPrismaWhere(parseRsql('status==a', WHITELIST), { fields: {} })).toThrow(BadRequestException);
  });

  it('mapper 返回 undefined → 空片段（资源层放弃该条件）', () => {
    const adapter: RsqlPrismaAdapter = { fields: { status: () => undefined } };
    expect(rsqlToPrismaWhere(parseRsql('status==a', WHITELIST), adapter)).toEqual({});
  });
});
