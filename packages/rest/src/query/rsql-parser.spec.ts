import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { parseRsql } from './rsql-parser.ts';
import type { RsqlComparison, RsqlGroup, RsqlNode, RsqlWhitelist } from './rsql-types.ts';

/**
 * RSQL 子集解析器（REST_API_STANDARD §四.2 / §八.6）：
 * 语法/护栏/白名单违规一律 400；语法错误固定文案 "Invalid RSQL filter syntax"，
 * 护栏超限固定文案 "filter is too complex"。
 */
const FULL_WHITELIST: RsqlWhitelist = {
  selectors: {
    status: {},
    name: {},
    level: {},
    amount: {},
    'profile.city': {},
  },
};

function expectBadRequest(fn: () => unknown, msg?: string): BadRequestException {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(BadRequestException);
  const bad = caught as BadRequestException;
  if (msg !== undefined) {
    expect(bad.message).toBe(msg);
  }
  return bad;
}

function cmp(node: RsqlNode): RsqlComparison {
  expect(node.kind).toBe('comparison');
  return node as RsqlComparison;
}

function group(node: RsqlNode): RsqlGroup {
  expect(node.kind).not.toBe('comparison');
  return node as RsqlGroup;
}

describe('parseRsql 算子', () => {
  it('== / != 等值与不等', () => {
    expect(cmp(parseRsql('status==active', FULL_WHITELIST))).toEqual({ kind: 'comparison', selector: 'status', operator: 'eq', values: ['active'] });
    expect(cmp(parseRsql('status!=active', FULL_WHITELIST))).toEqual({ kind: 'comparison', selector: 'status', operator: 'ne', values: ['active'] });
  });

  it('比较算子 =gt= =ge= =lt= =le=', () => {
    expect(cmp(parseRsql('amount=gt=100', FULL_WHITELIST)).operator).toBe('gt');
    expect(cmp(parseRsql('amount=ge=100', FULL_WHITELIST)).operator).toBe('ge');
    expect(cmp(parseRsql('amount=lt=100', FULL_WHITELIST)).operator).toBe('lt');
    expect(cmp(parseRsql('amount=le=100', FULL_WHITELIST)).operator).toBe('le');
  });

  it('=in= / =out=：括号多值列表；单值也允许', () => {
    expect(cmp(parseRsql('status=in=(a,b,c)', FULL_WHITELIST)).values).toEqual(['a', 'b', 'c']);
    expect(cmp(parseRsql('status=out=(a,b)', FULL_WHITELIST)).operator).toBe('out');
    expect(cmp(parseRsql('status=in=a', FULL_WHITELIST)).values).toEqual(['a']);
  });

  it('值列表内的逗号是分隔符、不是 OR', () => {
    const node = cmp(parseRsql('status=in=(a,b)', FULL_WHITELIST));
    expect(node.values).toEqual(['a', 'b']);
    expect(node.operator).toBe('in');
  });

  it('引号值（含空白）；单双引号均可', () => {
    expect(cmp(parseRsql('name=="Zhang San"', FULL_WHITELIST)).values).toEqual(['Zhang San']);
    expect(cmp(parseRsql("name=='Zhang San'", FULL_WHITELIST)).values).toEqual(['Zhang San']);
  });

  it('嵌套路径 selector（点号）', () => {
    expect(cmp(parseRsql('profile.city==shanghai', FULL_WHITELIST)).selector).toBe('profile.city');
  });

  it('空字符串引号值允许（字面空值）', () => {
    expect(cmp(parseRsql('name==""', FULL_WHITELIST)).values).toEqual(['']);
  });
});

describe('parseRsql 组合与优先级', () => {
  it('AND「;」结合紧于 OR「,」：a==1;b==2,c==3 → or[and[a,b], c]', () => {
    const root = group(parseRsql('status==1;name==2,level==3', FULL_WHITELIST));
    expect(root.kind).toBe('or');
    expect(root.children).toHaveLength(2);
    const left = group(root.children[0]);
    expect(left.kind).toBe('and');
    expect(left.children.map((child) => cmp(child).selector)).toEqual(['status', 'name']);
    expect(cmp(root.children[1]).selector).toBe('level');
  });

  it('分组括号：(a==1,b==2);c==3 → and[or[a,b], c]', () => {
    const node = group(parseRsql('(status==1,name==2);level==3', FULL_WHITELIST));
    expect(node.kind).toBe('and');
    expect(group(node.children[0]).kind).toBe('or');
    expect(cmp(node.children[1]).selector).toBe('level');
  });

  it('单括号组透明：((status==1)) → 比较条件本身', () => {
    const node = parseRsql('((status==1))', FULL_WHITELIST);
    expect(node.kind).toBe('comparison');
  });
});

describe('parseRsql 通配（仅 *x* contains 形态）', () => {
  it('*x* → contains，值为剥除星号后的串', () => {
    expect(cmp(parseRsql('name==*acme*', FULL_WHITELIST))).toEqual({ kind: 'comparison', selector: 'name', operator: 'contains', values: ['acme'] });
  });

  it('引号包裹的 *x* 同样归一 contains', () => {
    expect(cmp(parseRsql('name=="*acme*"', FULL_WHITELIST)).operator).toBe('contains');
  });

  it('非 *x* 通配形态一律语法 400：x* / *x / a*b / **', () => {
    for (const bad of ['name==acme*', 'name==*acme', 'name==a*cme*', 'name==ac*me', 'name==**']) {
      expectBadRequest(() => parseRsql(bad, FULL_WHITELIST), 'Invalid RSQL filter syntax');
    }
  });

  it('通配仅限 ==：比较算子上出现 * → 语法 400', () => {
    expectBadRequest(() => parseRsql('amount=gt=*x*', FULL_WHITELIST), 'Invalid RSQL filter syntax');
  });
});

describe('parseRsql 语法错误（400 "Invalid RSQL filter syntax"）', () => {
  const badCases = [
    'status==', // 缺值
    'status', // 缺算子
    '==active', // 缺 selector
    'status=foo=1', // 未知算子
    '(status==1', // 括号未闭合
    'status==1)', // 多余右括号
    '(status==1;name==2))', // 右括号溢出
    'status==1 name==2', // 裸空白分隔
    'status==;name==2', // 空值
    'status==1;;name==2', // 连续分号
    'status==1,', // 尾随逗号
    ',status==1', // 首逗号
    'status=in=()', // 空多值列表
    'status=in=(a,b', // 多值列表未闭合
    'status=in=(a,,b)', // 空值段
    'status=in=(a,b))', // 多值列表后溢出
    'name=="unclosed', // 引号未闭合
    "name=='x'y", // 引号后残留
    'status==x=y', // 裸值内保留字符 =
    '', // 空串（上游应视为未传，防御性 400）
  ];

  it.each(badCases)('%s → 400', (filter) => {
    expectBadRequest(() => parseRsql(filter, FULL_WHITELIST), 'Invalid RSQL filter syntax');
  });
});

describe('parseRsql 复杂度护栏（400 "filter is too complex"）', () => {
  it('长度 ≤4096 字节：4096 通过、4097 拒绝', () => {
    const ok = `name==${'x'.repeat(4090)}`;
    expect(ok.length).toBe(4096);
    expect(cmp(parseRsql(ok, FULL_WHITELIST)).values[0]).toHaveLength(4090);
    expectBadRequest(() => parseRsql(`${ok}x`, FULL_WHITELIST), 'filter is too complex');
  });

  it('节点 ≤100：100 条通过、101 条拒绝', () => {
    const build = (n: number) => Array.from({ length: n }, () => 'status==1').join(';');
    const node = parseRsql(build(100), FULL_WHITELIST);
    expect(group(node).children).toHaveLength(100);
    expectBadRequest(() => parseRsql(build(101), FULL_WHITELIST), 'filter is too complex');
  });

  it('深度 ≤8：8 层括号通过、9 层拒绝', () => {
    const depth8 = `${'('.repeat(8)}status==1${')'.repeat(8)}`;
    expect(parseRsql(depth8, FULL_WHITELIST).kind).toBe('comparison');
    expectBadRequest(() => parseRsql(`${'('.repeat(9)}status==1${')'.repeat(9)}`, FULL_WHITELIST), 'filter is too complex');
  });

  it('AND/OR 平铺不增深度：仅受节点数约束', () => {
    const flat = Array.from({ length: 50 }, (_, i) => `status==${i}`).join(';');
    expect(group(parseRsql(flat, FULL_WHITELIST)).children).toHaveLength(50);
  });
});

describe('parseRsql 白名单（§四.2）', () => {
  it('未登记 selector → 400（msg 带字段名）', () => {
    expectBadRequest(() => parseRsql('hack==1', FULL_WHITELIST), 'filter 包含未知的筛选字段: hack');
  });

  it('资源级算子白名单：违禁 operator → 400', () => {
    const whitelist: RsqlWhitelist = {
      selectors: { status: {} },
      // 枚举字段资源惯例：只开放等值/集合算子
      operators: ['eq', 'ne', 'in', 'out'],
    };
    expect(parseRsql('status==a', whitelist).kind).toBe('comparison');
    expectBadRequest(() => parseRsql('status=gt=1', whitelist), 'filter 不支持操作符: =gt=');
  });

  it('字段级算子白名单收紧：该字段不允许的比较符 → 400', () => {
    const whitelist: RsqlWhitelist = {
      selectors: { status: { operators: ['eq', 'in'] } },
    };
    expect(parseRsql('status=in=(a,b)', whitelist).kind).toBe('comparison');
    expectBadRequest(() => parseRsql('status=gt=1', whitelist), 'filter 字段 status 不支持操作符: =gt=');
  });

  it('contains 需字段白名单显式允许', () => {
    const whitelist: RsqlWhitelist = {
      selectors: { name: { operators: ['eq', 'contains'] }, status: { operators: ['eq'] } },
    };
    expect(cmp(parseRsql('name==*x*', whitelist)).operator).toBe('contains');
    expectBadRequest(() => parseRsql('status==*x*', whitelist), 'filter 字段 status 不支持操作符: ==*x*');
  });
});
