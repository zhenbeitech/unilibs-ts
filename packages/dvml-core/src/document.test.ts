import { portalHomeExample } from '@zhenbei/unilibs-dvml-schema';
import { describe, expect, it, vi } from 'vitest';

import { DocumentModel } from './editor/document.js';

const createDoc = () => DocumentModel.create(portalHomeExample);

describe('DocumentModel：原方案 §79 Demo E（undo/redo）+ §73 编程式验收', () => {
  it('从示例页创建：根/节点/manifest 可读', () => {
    const doc = createDoc();
    expect(doc.getRoot().type).toBe('page');
    expect(doc.getRoot().getChildren()).toHaveLength(6);
    const banner = doc.getNode('banner-1')!;
    expect(banner.type).toBe('banner');
    expect(banner.getManifest()?.name).toBe('轮播图');
    expect(banner.getParent()!.id).toBe('root');
  });

  it('updateProps → undo → redo（原方案 §73 验收路径）', () => {
    const doc = createDoc();
    expect(doc.canUndo).toBe(false);

    doc.updateProps('title-1', 'text', '新标题');
    expect(doc.getNode('title-1')!.getProps()['text']).toBe('新标题');
    expect(doc.canUndo).toBe(true);

    doc.undo();
    expect(doc.getNode('title-1')!.getProps()['text']).toBe('热门推荐');

    doc.redo();
    expect(doc.getNode('title-1')!.getProps()['text']).toBe('新标题');
  });

  it('updateEvents 整组替换/清空，undo 恢复（M5 Action DSL）', () => {
    const doc = createDoc();
    doc.updateEvents('title-1', { tap: { type: 'toast', text: '你好' } });
    expect((doc.getNode('title-1')!.getEvents() as { tap?: unknown }).tap).toEqual({ type: 'toast', text: '你好' });

    doc.updateEvents('title-1', { tap: { type: 'back' } });
    expect((doc.getNode('title-1')!.getEvents() as { tap?: unknown }).tap).toEqual({ type: 'back' });

    doc.undo();
    expect((doc.getNode('title-1')!.getEvents() as { tap?: unknown }).tap).toEqual({ type: 'toast', text: '你好' });

    doc.updateEvents('title-1', null);
    expect(doc.getNode('title-1')!.getEvents()).toEqual({});

    doc.undo();
    expect((doc.getNode('title-1')!.getEvents() as { tap?: unknown }).tap).toEqual({ type: 'toast', text: '你好' });
  });

  it('updateProps 支持数组路径且 undo 恢复旧值', () => {
    const doc = createDoc();
    doc.updateProps('banner-1', 'items.0.image', 'https://cdn.example.com/new.jpg');
    expect((doc.getNode('banner-1')!.getProps()['items'] as Array<unknown>)[0]).toMatchObject({
      image: 'https://cdn.example.com/new.jpg',
    });
    doc.undo();
    expect((doc.getNode('banner-1')!.getProps()['items'] as Array<unknown>)[0]).toMatchObject({
      image: 'https://cdn.example.com/banner-1.jpg',
    });
  });

  it('insertNode → undo → redo；插入非容器抛错', () => {
    const doc = createDoc();
    doc.insertNode('root', { id: 'gap-x', type: 'spacer', props: { height: 8 } }, 0);
    expect(doc.getRoot().getChildren()[0]!.id).toBe('gap-x');

    doc.undo();
    expect(doc.getNode('gap-x')).toBeNull();
    doc.redo();
    expect(doc.getNode('gap-x')).not.toBeNull();

    expect(() => doc.insertNode('title-1', { id: 'x', type: 'text' })).toThrow();
  });

  it('removeNode → undo → redo', () => {
    const doc = createDoc();
    doc.removeNode('banner-1');
    expect(doc.getNode('banner-1')).toBeNull();
    expect(doc.getRoot().getChildren()).toHaveLength(5);

    doc.undo();
    expect(doc.getNode('banner-1')!.type).toBe('banner');
    doc.redo();
    expect(doc.getNode('banner-1')).toBeNull();
  });

  it('moveNode 到指定位置，undo 回原位；移入自身子树抛错', () => {
    const doc = createDoc();
    doc.insertNode('root', { id: 'wrap', type: 'container', props: {}, children: [] });
    doc.insertNode('wrap', { id: 'inner', type: 'container', props: {}, children: [] });
    doc.insertNode('inner', { id: 'leaf', type: 'text', props: { text: 'in' } });

    expect(() => doc.moveNode('wrap', 'inner', 0)).toThrow(/own subtree/);

    doc.moveNode('gap-1', 'root', 0);
    expect(doc.getRoot().getChildren()[0]!.id).toBe('gap-1');
    doc.undo();
    expect(doc.getRoot().getChildren()[0]!.id).toBe('banner-1');
  });

  it('duplicateNode 复制子树且全树 id 唯一，undo 移除克隆', () => {
    const doc = createDoc();
    const cloneId = doc.duplicateNode('grid-1');
    expect(cloneId).not.toBe('grid-1');

    interface IdTree {
      id: string;
      children: Array<IdTree>;
    }
    const toTree = (model: { id: string; getChildren: () => Array<unknown> }): IdTree => ({
      id: model.id,
      children: model.getChildren().map((child) => toTree(child as { id: string; getChildren: () => Array<unknown> })),
    });
    const ids = new Set<string>();
    const collect = (node: IdTree): void => {
      expect(ids.has(node.id)).toBe(false);
      ids.add(node.id);
      node.children.forEach(collect);
    };
    collect(toTree(doc.getRoot()));

    const gridModels = doc
      .getRoot()
      .getChildren()
      .filter((child) => child.type === 'grid');
    expect(gridModels).toHaveLength(2);
    expect(gridModels[1]!.id).toBe(cloneId);

    doc.undo();
    expect(doc.getNode(cloneId)).toBeNull();
  });

  it('updateStyle undo 恢复未定义', () => {
    const doc = createDoc();
    doc.updateStyle('banner-1', 'margin', '12rpx 0');
    expect(doc.getNode('banner-1')!.getStyle()['margin']).toBe('12rpx 0');
    doc.undo();
    expect(doc.getNode('banner-1')!.getStyle()['margin']).toBeUndefined();
  });

  it('selection 收敛：undo 移除选中节点后清空选中', () => {
    const doc = createDoc();
    doc.selection.select('banner-1');
    doc.removeNode('banner-1');
    expect(doc.selection.selectedNodeId).toBeNull();
  });

  it('resolveInsertTargetId：叶子选中就近回溯容器，未选/根落页面根', () => {
    const doc = createDoc();
    doc.insertNode('root', {
      id: 'box-1',
      type: 'container',
      props: { direction: 'column' },
      children: [{ id: 'tag-x', type: 'text', props: { text: 'hi' } }],
    });
    // 选中容器内叶子 → 落最近容器祖先（兄弟语义）
    expect(doc.resolveInsertTargetId('tag-x')).toBe('box-1');
    expect(doc.resolveInsertTargetId('box-1')).toBe('box-1');
    // 根直挂的叶子 → 回溯到页面根
    expect(doc.resolveInsertTargetId('title-1')).toBe('root');
    // 未选/显式根 → 页面根
    expect(doc.resolveInsertTargetId(null)).toBe('root');
    expect(doc.resolveInsertTargetId(undefined)).toBe('root');
    expect(doc.resolveInsertTargetId('root')).toBe('root');
    // 不存在的 id 与根等价（编辑器 selectedId 兜底语义）
    expect(doc.resolveInsertTargetId('ghost')).toBe('root');
  });

  it('id 分配以文档现状为准：重载后插入/复制不再与历史 n-* 撞号', () => {
    const doc = createDoc();
    // 模拟历史会话持久化下来的 n-1（编辑器重载后进程内计数归零的场景）
    doc.insertNode('root', { id: 'n-1', type: 'text', props: { text: '旧节点' } });
    const allocate = doc.createNodeIdAllocator();
    expect(allocate()).toBe('n-2');
    expect(allocate()).toBe('n-3');

    // 复制命令走同一分配器：克隆 id 不与现有 n-* 冲突
    const cloneId = doc.duplicateNode('n-1');
    expect(cloneId).not.toBe('n-1');
    expect(doc.getNode(cloneId)).not.toBeNull();
    expect(doc.validate().issues.filter((issue) => issue.code === 'DUPLICATE_ID')).toHaveLength(0);
  });

  it('insertNode 挂载重复 id 直接抛错（fail fast，不静默覆盖）', () => {
    const doc = createDoc();
    expect(() => doc.insertNode('root', { id: 'banner-1', type: 'text', props: {} })).toThrow(/节点 id 重复/);
  });

  it('subscribe 触发与退订', () => {
    const doc = createDoc();
    const listener = vi.fn();
    const unsubscribe = doc.subscribe(listener);
    doc.updateProps('title-1', 'text', 'x');
    doc.undo();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    doc.redo();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('dirty 状态：命令后 dirty，markSaved 复位并通知订阅者', () => {
    const doc = createDoc();
    expect(doc.isDirty).toBe(false);
    doc.updateProps('title-1', 'text', 'x');
    expect(doc.isDirty).toBe(true);
    const listener = vi.fn();
    doc.subscribe(listener);
    doc.markSaved();
    expect(doc.isDirty).toBe(false);
    // 复位必须广播：否则依赖 isDirty 的保存指示（React setState 同值 bailout）不会刷新
    expect(listener).toHaveBeenCalledTimes(1);
    doc.markSaved(); // 已是干净状态，重复调用不重复广播
    expect(listener).toHaveBeenCalledTimes(1);
    doc.undo();
    expect(doc.isDirty).toBe(true);
  });

  it('toJSON/validate 往返：序列化结果通过三层校验', () => {
    const doc = createDoc();
    doc.updateProps('title-1', 'text', '保存前改动');
    const json = doc.toJSON();
    expect(json.schemaVersion).toBe('1.0');
    expect(json.page.name).toBe('门户首页');
    expect(doc.validate().ok).toBe(true);

    const reopened = DocumentModel.create(json);
    expect(reopened.getNode('title-1')!.getProps()['text']).toBe('保存前改动');
  });

  it('createEmpty 空页可用且校验通过', () => {
    const doc = DocumentModel.createEmpty('活动页');
    expect(doc.name).toBe('活动页');
    expect(doc.validate().ok).toBe(true);
    doc.setName('双十一活动');
    expect(doc.name).toBe('双十一活动');
  });
});
