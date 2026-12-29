/**
 * 内核分层守卫（2026-09-13 内核分层规范 §一.2）：dvml-core 是引擎内核——
 * 禁止 import react（内核零 UI 框架）、禁止 import dvml-renderer（呈现层在
 * 内核之上）。文件系统扫描源码，违反即测试失败（可执行的层级封装）。
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function collectSourceFiles(dir: string): Array<string> {
  const files: Array<string> = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) {
      files.push(full);
    }
  }
  return files;
}

describe('dvml-core 内核分层守卫', () => {
  const srcDir = join(__dirname);
  const files = collectSourceFiles(srcDir);

  it('内核存在源码文件（守卫自身有效性）', () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it('内核禁止 import react（零 UI 框架）', () => {
    const violations = files.filter((file) => /from ['"]react['"]/.test(readFileSync(file, 'utf-8')));
    expect(violations, `内核出现 react 依赖：${violations.join(', ')}`).toEqual([]);
  });

  it('内核禁止 import dvml-renderer（呈现层只能被内核之上的层引用）', () => {
    const violations = files.filter((file) => /@zhenbei\/unilibs-dvml-renderer/.test(readFileSync(file, 'utf-8')));
    expect(violations, `内核反向依赖呈现层：${violations.join(', ')}`).toEqual([]);
  });

  it('内核对引擎家族的依赖仅限 dvml-schema（协议+物料目录）', () => {
    const allowed = /^@zhenbei\/unilibs-dvml-schema$/; // 引用串已剥离引号，仅允许协议+物料目录包
    const offenders = files.filter((file) => {
      const imports = readFileSync(file, 'utf-8').match(/@zhenbei\/unilibs-[a-z-]+/g) ?? [];
      return imports.some((reference) => !allowed.test(reference));
    });
    expect(offenders, `内核引入了协议层之外的引擎家族包：${offenders.join(', ')}`).toEqual([]);
  });
});
