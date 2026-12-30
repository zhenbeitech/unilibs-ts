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

describe('rest-client 层级纪律', () => {
  const imports = collectImports(SRC_ROOT);

  it('only imports declared protocol dependencies', () => {
    const violations: Array<string> = [];
    for (const [file, specs] of imports) {
      for (const spec of specs) {
        if (spec.startsWith('@zhenbei/') && spec !== '@zhenbei/unilibs-rest') {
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
