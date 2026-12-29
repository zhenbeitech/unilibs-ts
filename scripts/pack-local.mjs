#!/usr/bin/env node
/**
 * 本地开发用打包：各包 pack 到仓库根 dist-local/<short>.tgz（稳定文件名，不随版本变）。
 *
 * 供未走 git tag 的消费方以 file: 直装：
 *   pnpm add file:../../unilibs/unilibs-ts/dist-local/rest.tgz file:../../unilibs/unilibs-ts/dist-local/base.tgz
 *
 * 注意：tarball 内跨包依赖已由 pnpm pack 改写为真实版本号（如 0.1.0），消费方需同时
 * 直装兄弟包（或用 pnpm overrides 锁定），与 git tag 分发的接入形态一致。
 * 改库后需重跑本脚本 + 消费方 pnpm install（file: 语义）。
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(repoRoot, 'dist-local');

function run(cmd, args) {
  return execFileSync(cmd, args, { cwd: repoRoot, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir);
const packages = ['base', 'rest', 'testing', 'iam'];

for (const short of packages) {
  const pkgDir = join(repoRoot, 'packages', short);
  const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf-8'));
  run('pnpm', ['--filter', manifest.name, 'pack', '--pack-destination', outDir]);
  const produced = readdirSync(outDir).find((f) => f.startsWith(`zhenbei-unilibs-ts-${short}-`) && f.endsWith('.tgz'));
  cpSync(join(outDir, produced), join(outDir, `${short}.tgz`));
  rmSync(join(outDir, produced));
  console.log(`✓ dist-local/${short}.tgz（${manifest.name}@${manifest.version}）`);
}

