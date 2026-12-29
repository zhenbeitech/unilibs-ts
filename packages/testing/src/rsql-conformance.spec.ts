import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// query 域自 rest 根入口取得（0.3.0 单一导出）
import { parseRsql, type RsqlNode, type RsqlOperator, type RsqlWhitelist } from '@zhenbei/unilibs-ts-rest';

const fixturesDir = fileURLToPath(new URL('../fixtures', import.meta.url));

interface CorpusField {
  kind: 'enum' | 'string' | 'number' | 'time' | 'bool';
  ops: string[];
}
interface CorpusCase {
  name: string;
  input: string;
  expect: 'accept' | 'reject' | 'unset';
  errorCategory?: 'syntax' | 'complexity' | 'whitelist' | 'valueFormat';
  errorMessage?: string;
}
interface Corpus {
  fields: Record<string, CorpusField>;
  cases: CorpusCase[];
}

/** wire 算子符号 → parseRsql 白名单的算子名（以 rsql-types.ts 现文键名为准，不一致处改这里） */
const OP_NAME: Record<string, RsqlOperator> = {
  '==': 'eq',
  '!=': 'ne',
  '=in=': 'in',
  '=out=': 'out',
  '=gt=': 'gt',
  '=ge=': 'ge',
  '=lt=': 'lt',
  '=le=': 'le',
};

function whitelistOf(corpus: Corpus): RsqlWhitelist {
  const selectors: Record<string, { operators: RsqlOperator[] }> = {};
  for (const [sel, field] of Object.entries(corpus.fields)) {
    const operators = field.ops.map((op) => OP_NAME[op]);
    // contains 由 ==*x* 归一而来：string 类字段只要允许 == 就同时放行 contains
    if (field.kind === 'string' && field.ops.includes('==')) {
      operators.push('contains');
    }
    selectors[sel] = { operators };
  }
  return { selectors };
}

/** kind 级字面量走查（adapter 职责的 runner 侧替身）：time/number/bool 形态违例 → throw */
function validateLiterals(node: RsqlNode, corpus: Corpus): void {
  // 判别守卫用否定单字面量形式：本仓 TS 6.0.3 下「=== 'and' || === 'or'」+ 提前 return 不触发联合窄化
  if (node.kind !== 'comparison') {
    for (const child of node.children) {
      validateLiterals(child, corpus);
    }
    return;
  }
  const field = corpus.fields[node.selector];
  if (!field) {
    throw new Error(`Unknown filter selector: ${node.selector}`);
  }
  // contains 仅 string 类字段合法（whitelist 已拦一道，这里兜底 kind 断言）
  if (node.operator === 'contains' && field.kind !== 'string') {
    throw new Error(`${node.selector} does not allow contains`);
  }
  for (const value of node.values) {
    if (field.kind === 'time' && Number.isNaN(Date.parse(value))) {
      throw new Error(`${node.selector} expects an ISO-8601 time, got: ${value}`);
    }
    if (field.kind === 'number' && !/^-?\d+(\.\d+)?$/.test(value)) {
      throw new Error(`${node.selector} expects a numeric value, got: ${value}`);
    }
    if (field.kind === 'bool' && value !== 'true' && value !== 'false') {
      throw new Error(`${node.selector} expects true/false, got: ${value}`);
    }
  }
}

const corpus: Corpus = JSON.parse(
  readFileSync(`${fixturesDir}/rsql-conformance.golden.json`, 'utf-8'),
);

describe(`RSQL 一致性语料（${corpus.cases.length} 例，正本 vendor 副本）`, () => {
  const whitelist = whitelistOf(corpus);

  for (const c of corpus.cases) {
    it(c.name, () => {
      if (c.expect === 'unset') {
        // 空白视为未传：基座约定（page-query 层处理），parseRsql 直接收空白的行为不在语料范围
        return;
      }
      if (c.expect === 'accept') {
        let node: RsqlNode;
        expect(() => {
          node = parseRsql(c.input, whitelist);
          validateLiterals(node!, corpus);
        }).not.toThrow();
      } else {
        let err: unknown;
        let accepted = false;
        try {
          validateLiterals(parseRsql(c.input, whitelist), corpus);
          accepted = true;
        } catch (e) {
          err = e;
        }
        if (accepted || err === undefined) {
          expect.unreachable(`${c.name} 应 reject（${c.errorCategory}）`);
        }
        const msg = err instanceof Error ? err.message : String(err);
        if (c.errorMessage) {
          expect(msg).toBe(c.errorMessage);
        } else {
          expect(msg.length).toBeGreaterThan(0);
        }
      }
    });
  }
});
