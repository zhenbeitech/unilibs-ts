#!/usr/bin/env node
/**
 * 全家族「单一导出」守卫（2026-10-12，对位 unilibs-web/scripts/check-single-export.mjs）
 *
 * 标准：每包 exports 的代码口只许一个 "."（types → ./dist/index.d.ts，
 * default → ./dist/index.js，main/types 顶层字段同步）；豁免口按包白名单：
 *   - @zhenbei/unilibs-iam    "./nest"      —— optional peer 隔离（@nestjs/common 为
 *     optional peer，桶式再导出会炸纯 DI 消费方的根入口）
 *   - @zhenbei/unilibs-testing "./fixtures/*" —— 跨语言 golden 契约数据口（非代码）
 * 家族单一版本：所有公开包同版步进，包含跨仓共享的 utils。
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const packagesRoot = new URL('../packages/', import.meta.url).pathname;
const exemptions = {
  '@zhenbei/unilibs-iam': { './nest': 'optional peer 隔离（@nestjs/common）' },
  '@zhenbei/unilibs-testing': { './fixtures/*': '跨语言 golden 契约数据口' },
};
const violations = [];
const versions = new Map();
let checked = 0;

for (const d of readdirSync(packagesRoot).filter((x) => !x.startsWith('.'))) {
  const pkgPath = join(packagesRoot, d, 'package.json');
  if (!existsSync(pkgPath)) continue;
  checked++;
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const name = pkg.name ?? d;
  versions.set(name, pkg.version);

  if (name !== `@zhenbei/unilibs-${d}`) {
    violations.push(`${d}: 包名应为 @zhenbei/unilibs-${d}，实际为 ${name}`);
  }

  // The NestJS REST entry point loads Swagger decorators as soon as it is imported.
  if (d === 'rest-nest' && (!pkg.peerDependencies?.['@nestjs/swagger'] || pkg.peerDependenciesMeta?.['@nestjs/swagger']?.optional)) {
    violations.push(`${name}: @nestjs/swagger must be a required peer dependency`);
  }

  const exports = pkg.exports;
  if (!exports || typeof exports !== 'object') {
    violations.push(`${name}: 无 exports 字段（裸 main，深度导入不设防）`);
    continue;
  }

  const keys = Object.keys(exports);
  const allowed = Object.keys(exemptions[name] ?? {});
  const extra = keys.filter((k) => k !== '.' && !allowed.includes(k));
  if (!keys.includes('.')) {
    violations.push(`${name}: 缺 "." 主口，实际 ${JSON.stringify(keys)}`);
  }
  if (extra.length) {
    violations.push(
      `${name}: 白名单外子路径口 ${JSON.stringify(extra)}（豁免须在守卫登记并注明理由）`,
    );
  }

  const entry = exports['.'];
  const expected = { types: './dist/index.d.ts', default: './dist/index.js' };
  if (JSON.stringify(entry) !== JSON.stringify(expected)) {
    violations.push(`${name}: exports["."] 必须指向 dist/index（实际 ${JSON.stringify(entry)}）`);
  }
  if (pkg.main !== './dist/index.js' || pkg.types !== './dist/index.d.ts') {
    violations.push(
      `${name}: main/types 必须为 ./dist/index.js|d.ts（实际 ${pkg.main} | ${pkg.types}）`,
    );
  }
}

if (violations.length) {
  console.error('单一导出守卫违例：');
  for (const v of violations) console.error('  ✗ ' + v);
  process.exit(1);
}
console.log(`✓ 单一导出检查通过（${checked} 包 "." 单口 × dist/index；豁免口 ${JSON.stringify(exemptions)}）`);

// 家族单一版本：全部包必须同版步进
const distinct = [...new Set(versions.values())];
if (distinct.length > 1) {
  console.error('家族版本不齐：' + [...versions.entries()].map(([n, v]) => `${n}@${v}`).join(', '));
  process.exit(1);
}
console.log(`✓ 家族单一版本 ${distinct[0]}（${versions.size} 包）`);
