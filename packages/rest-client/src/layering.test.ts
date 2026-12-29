/**
 * 包层级纪律守卫（kernel-layering 模式，同 http / utils）。
 * 断言：@zhenbei/unilibs-rest-client 零宿主耦合，不消费组件/形态层（shadcn-ui / ui-kit-* /
 * ui-patterns / portal-kit）。rsql 构造正本暂驻 @zhenbei/unilibs-utils（允许依赖，
 * http 包依赖 utils 契约的先例）。
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = __dirname;

/** 剥注释后扫描，防 JSDoc 提及包名误报 */
function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function collectImports(dir: string): Map<string, Set<string>> {
  const imports = new Map<string, Set<string>>();

  const walk = (current: string) => {
    for (const name of readdirSync(current)) {
      if (name.startsWith('.') || name.endsWith('.test.ts')) continue;
      const full = join(current, name);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.tsx?$/.test(name)) continue;
      const code = stripComments(readFileSync(full, 'utf8'));
      const specifiers = new Set<string>();
      for (const m of code.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)) {
        const spec = m[1];
        if (!spec.startsWith('.')) specifiers.add(spec);
      }
      imports.set(full, specifiers);
    }
  };

  walk(dir);
  return imports;
}

const COMPONENT_LAYER_PREFIXES = [
  '@zhenbei/unilibs-shadcn-ui',
  '@zhenbei/unilibs-ui-kit-',
  '@zhenbei/unilibs-ui-patterns',
  '@zhenbei/unilibs-portal-kit',
];

describe('rest-client 层级纪律', () => {
  const imports = collectImports(SRC_ROOT);

  it('不消费组件/形态层（shadcn-ui / ui-kit-* / ui-patterns / portal-kit）', () => {
    const violations: Array<string> = [];
    for (const [file, specs] of imports) {
      for (const spec of specs) {
        if (COMPONENT_LAYER_PREFIXES.some((prefix) => spec.startsWith(prefix))) {
          violations.push(`${file.replace(SRC_ROOT, '.')} → ${spec}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('守卫有效性：扫描面覆盖三域源文件与根入口', () => {
    expect(imports.size).toBeGreaterThanOrEqual(4);
    const files = [...imports.keys()].map((f) => f.split('/').pop() ?? '');
    for (const expected of ['problem.ts', 'pagination.ts', 'query.ts', 'index.ts']) {
      expect(files).toContain(expected);
    }
  });
});
