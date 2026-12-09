#!/usr/bin/env node
/**
 * unilibs-ts 多包 git 分发脚本
 *
 * 产出形态（对齐 unilibs-go「一仓多 module、按 module 打 tag」，npm 侧等价实现）：
 *   - 每包 build → `pnpm pack`（自动把 workspace:* 改写为真实版本号）
 *   - 跨包依赖（@unilibs/*）在分发物里改写为兄弟包 git tag 引用
 *   - tarball 内容（strip package/）以 git plumbing（临时 index + commit-tree）提交到
 *     dist/<short> 分支并打 <short>-v<version> tag——全程不切分支、不动开发工作树
 *
 * 消费端接入（每个消费方一次性两步）：
 *   1) pnpm-workspace.yaml 加 `blockExoticSubdeps: false`（pnpm 12 默认禁 git 子依赖）
 *   2) pnpm add git+ssh://<REMOTE>#<pkg>-v<version> —— 按需选包，跨包兄弟经 tag 自动拉取
 *
 * 用法：node scripts/publish-dist.mjs [--dry-run] [--remote=<git-url>]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const remoteArg = argv.find((a) => a.startsWith('--remote='));
const SCOPE = '@unilibs';

function run(cmd, args, cwd = repoRoot, env = {}) {
  return execFileSync(cmd, args, {
    cwd,
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, ...env },
  }).trim();
}

/** 分发用远端：显式 --remote 优先，缺省 origin；输出归一为 git+ssh://host/path 形态 */
function remoteForDist() {
  let r = remoteArg ? remoteArg.slice('--remote='.length) : '';
  if (!r) {
    try {
      r = run('git', ['remote', 'get-url', 'origin']);
    } catch {
      r = '';
    }
  }
  if (!r) throw new Error('无 origin 远端：需 --remote=<git-url>（或先 git remote add origin）');
  if (r.startsWith('git@')) return `git+ssh://${r.replace(':', '/')}`;
  if (r.startsWith('git+ssh://')) return r;
  if (r.startsWith('ssh://')) return r.replace(/^ssh:/, 'git+ssh:');
  if (r.startsWith('https://')) return r.replace(/^https:/, 'git+ssh:'); // 分发走 ssh（同 unilibs-go 机器准备的 insteadOf 惯例）
  return r;
}

const packages = ['base', 'rest', 'testing', 'iam'].map((short) => {
  const manifest = JSON.parse(readFileSync(join(repoRoot, 'packages', short, 'package.json'), 'utf-8'));
  return { short, name: manifest.name, version: manifest.version };
});

console.log(`▸ 构建 ${packages.length} 个包 …`);
run('pnpm', ['--recursive', 'run', 'build']);

const remote = remoteForDist();
const staging = mkdtempSync(join(tmpdir(), 'unilibs-dist-'));
const results = [];

try {
  for (const pkg of packages) {
    run('pnpm', ['--filter', pkg.name, 'pack', '--pack-destination', staging]);
    const tgz = join(staging, `unilibs-${pkg.short}-${pkg.version}.tgz`);
    if (!existsSync(tgz)) throw new Error(`pack 产物缺失：${tgz}（staging=${staging}）`);
    const extractDir = join(staging, `${pkg.short}-extract`);
    run('mkdir', ['-p', extractDir]);
    run('tar', ['-xzf', tgz, '-C', extractDir, '--strip-components=1']);

    // 跨包依赖改写为兄弟包 git tag
    const manifestPath = join(extractDir, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
    for (const section of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
      const deps = manifest[section];
      if (!deps) continue;
      for (const depName of Object.keys(deps)) {
        const sibling = packages.find((p) => p.name === depName);
        if (sibling) deps[depName] = `${remote}#${sibling.short}-v${sibling.version}`;
      }
    }
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    results.push({ pkg, extractDir, manifest });
    console.log(`▸ ${pkg.name}@${pkg.version} 打包与改写完成`);
  }

  if (dryRun) {
    console.log('\n[dry-run] 产物清单：');
    for (const r of results) {
      console.log(`  ${r.pkg.short}-v${r.pkg.version}`);
      console.log(`    dependencies: ${JSON.stringify(r.manifest.dependencies ?? {})}`);
    }
    process.exit(0);
  }

  for (const r of results) {
    const branch = `dist/${r.pkg.short}`;
    const tag = `${r.pkg.short}-v${r.pkg.version}`;
    const env = { GIT_INDEX_FILE: join(staging, `index-${r.pkg.short}`) };
    run('git', ['read-tree', '--empty'], repoRoot, env);
    run('git', ['add', '-A', '.'], r.extractDir, { ...env, GIT_DIR: join(repoRoot, '.git') });
    const tree = run('git', ['write-tree'], repoRoot, env);
    let parent = '';
    try {
      parent = execFileSync('git', ['rev-parse', '--verify', branch], {
        cwd: repoRoot,
        encoding: 'utf-8',
        env: { ...process.env, ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
    } catch {
      /* 首次发布：无父提交（rev-parse 的 stderr 不外溢） */
    }
    const commitArgs = ['commit-tree', tree, '-m', `dist ${r.pkg.name}@${r.pkg.version}`];
    if (parent) commitArgs.push('-p', parent);
    const commit = run('git', commitArgs, repoRoot, env);
    run('git', ['update-ref', `refs/heads/${branch}`, commit]);
    run('git', ['tag', '-f', tag, commit]);
    console.log(`✓ ${tag} → ${branch}（${commit.slice(0, 8)}）`);
  }
} finally {
  rmSync(staging, { recursive: true, force: true });
}

console.log(`
消费端接入（每个消费方一次性）：
  1) pnpm-workspace.yaml 加：blockExoticSubdeps: false
  2) 按需选包：pnpm add ${remote}#rest-v0.1.0（跨包兄弟自动经 tag 拉取）

推送（需人工确认）：git push origin ${packages.map((p) => `dist/${p.short}`).join(' ')} --tags
`);
