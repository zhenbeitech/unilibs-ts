import { portalHomeExample } from '@zhenbei/unilibs-dvml-schema';
import { describe, expect, it } from 'vitest';

import { createBuiltinMaterialRegistry } from './registry.js';
import { applyPatch } from './patch.js';

const registry = createBuiltinMaterialRegistry();

const base = () => JSON.parse(JSON.stringify(portalHomeExample));

describe('Patch DSL（原方案 §42-45：AI 只走 Patch，四操作白名单）', () => {
  it('add 追加 banner 节点并通过三层校验', () => {
    const result = applyPatch(base(), {
      ops: [
        {
          op: 'add',
          path: '/page/root/children/-',
          value: { id: 'banner-9', type: 'banner', props: { items: [] } },
        },
      ],
    }, registry);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    const root = (result.page as { page: { root: { children: Array<{ id: string }> } } }).page.root;
    expect(root.children.at(-1)?.id).toBe('banner-9');
  });

  it('replace 改文案、remove 删节点、move 调序', () => {
    const replaced = applyPatch(base(), { ops: [{ op: 'replace', path: '/page/root/children/4/props/text', value: '新标题' }] }, registry);
    expect(replaced.ok).toBe(true);

    const removed = applyPatch(base(), { ops: [{ op: 'remove', path: '/page/root/children/0' }] }, registry);
    expect(removed.ok).toBe(true);
    const removedRoot = (removed.page as { page: { root: { children: Array<{ id: string }> } } }).page.root;
    expect(removedRoot.children.some((child) => child.id === 'banner-1')).toBe(false);

    const moved = applyPatch(base(), {
      ops: [{ op: 'move', path: '/page/root/children/5', to: '/page/root/children/0' }],
    }, registry);
    expect(moved.ok).toBe(true);
    const movedRoot = (moved.page as { page: { root: { children: Array<{ id: string }> } } }).page.root;
    expect(movedRoot.children[0]!.id).toBe('feed-1');
  });

  it('指针越权拒绝：AI 不可触碰页面身份字段', () => {
    const result = applyPatch(base(), { ops: [{ op: 'replace', path: '/schemaVersion', value: '9.9' }] }, registry);
    expect(result.ok).toBe(false);
    expect(result.errors[0]).toContain('越权');

    const nameResult = applyPatch(base(), { ops: [{ op: 'replace', path: '/page/name', value: '改名' }] }, registry);
    expect(nameResult.ok).toBe(false);
  });

  it('op 白名单外与空 ops 拒绝（不 eval 任何表达式）', () => {
    const callResult = applyPatch(base(), { ops: [{ op: 'call' as never, path: '/page/root/props' }] }, registry);
    expect(callResult.ok).toBe(false);
    expect(callResult.errors[0]).toContain('白名单');

    const emptyResult = applyPatch(base(), { ops: [] }, registry);
    expect(emptyResult.ok).toBe(false);
  });

  it('数组数字索引越界拒绝（不产生稀疏洞，M10 联调回归）', () => {
    // replace 目标必须已存在
    const replaceResult = applyPatch(base(), {
      ops: [{ op: 'replace', path: '/page/root/children/9/props/text', value: '越界' }],
    }, registry);
    expect(replaceResult.ok).toBe(false);
    expect(replaceResult.errors[0]).toContain('数组索引越界');

    // add 允许 idx === length（追加），超出即拒
    const addAtLength = applyPatch(base(), {
      ops: [{ op: 'add', path: '/page/root/children/6', value: { id: 'sp-8', type: 'spacer', props: { height: 8 } } }],
    }, registry);
    expect(addAtLength.ok).toBe(true);

    const addBeyond = applyPatch(base(), {
      ops: [{ op: 'add', path: '/page/root/children/9', value: { id: 'sp-9', type: 'spacer', props: { height: 8 } } }],
    }, registry);
    expect(addBeyond.ok).toBe(false);
  });

  it('Patch 产物回填 DocumentModel 校验通过（Dry Run 语义）', () => {
    const result = applyPatch(base(), {
      ops: [{ op: 'add', path: '/page/root/children/-', value: { id: 'sp-9', type: 'spacer', props: { height: 8 } } }],
    }, registry);
    expect(result.ok).toBe(true);
  });
});
