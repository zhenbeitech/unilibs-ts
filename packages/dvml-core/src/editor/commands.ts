/**
 * Command 集（原方案 §14 第一批：insert/remove/move/duplicate/update-prop/update-style；
 * paste-node 随剪贴板在 console 层用 insert+updateProps 组合实现，不单列命令）。
 * 所有命令通过 DocInternals 操作树，execute 必须支持 redo 重入。
 */
import { deletePath, getPath, setPath } from '../paths.js';
import type { PageNode } from '@zhenbei/unilibs-dvml-schema';

import type { Command } from './history.js';

/** DocumentModel 暴露给命令的树操作面 */
export interface DocInternals {
  readonly root: PageNode;
  readonly nodes: Map<string, PageNode>;
  readonly parents: Map<string, string | null>;
  /** 摘下节点（连带子树），返回父 id 与原位置 */
  detach: (id: string) => { parentId: string; index: number; node: PageNode };
  /** 挂载到父的 index（越界尾插），返回实际 index */
  attach: (parentId: string, index: number, node: PageNode) => number;
  /** 批量分配与当前文档不冲突的节点 id（duplicate 整子树重发 id 用） */
  createNodeIdAllocator: () => () => string;
}

export class InsertNodeCommand implements Command {
  readonly type = 'insert-node';

  constructor(
    private readonly doc: DocInternals,
    private readonly parentId: string,
    private readonly node: PageNode,
    private readonly index?: number,
  ) {}

  execute(): void {
    this.doc.attach(this.parentId, this.index ?? Number.MAX_SAFE_INTEGER, this.node);
  }

  undo(): void {
    this.doc.detach(this.node.id);
  }
}

export class RemoveNodeCommand implements Command {
  readonly type = 'remove-node';
  private captured: { parentId: string; index: number; node: PageNode } | null = null;

  constructor(
    private readonly doc: DocInternals,
    private readonly nodeId: string,
  ) {}

  execute(): void {
    if (this.captured) {
      // redo：再次摘下
      if (this.doc.nodes.has(this.nodeId)) this.doc.detach(this.nodeId);
    } else {
      this.captured = this.doc.detach(this.nodeId);
    }
  }

  undo(): void {
    // remove 的 undo = 按捕获位置原样挂回
    if (this.captured) this.doc.attach(this.captured.parentId, this.captured.index, this.captured.node);
  }
}

export class MoveNodeCommand implements Command {
  readonly type = 'move-node';
  private from: { parentId: string; index: number } | null = null;

  constructor(
    private readonly doc: DocInternals,
    private readonly nodeId: string,
    private readonly parentId: string,
    private readonly index: number,
  ) {}

  execute(): void {
    const detached = this.doc.detach(this.nodeId);
    if (!this.from) this.from = { parentId: detached.parentId, index: detached.index };
    this.doc.attach(this.parentId, this.index, detached.node);
  }

  undo(): void {
    const detached = this.doc.detach(this.nodeId);
    if (this.from) this.doc.attach(this.from.parentId, this.from.index, detached.node);
  }
}

export class DuplicateNodeCommand implements Command {
  readonly type = 'duplicate-node';
  private clone: PageNode | null = null;
  private position: { parentId: string; index: number } | null = null;

  constructor(
    private readonly doc: DocInternals,
    private readonly nodeId: string,
  ) {}

  get cloneId(): string | null {
    return this.clone?.id ?? null;
  }

  execute(): void {
    if (!this.clone) {
      const original = this.doc.nodes.get(this.nodeId);
      const parentId = this.doc.parents.get(this.nodeId);
      if (!original || parentId === undefined || parentId === null) {
        throw new Error(`node not found or is root: ${this.nodeId}`);
      }
      const siblings = this.doc.nodes.get(parentId)?.children ?? [];
      const originalIndex = siblings.findIndex((child) => child.id === this.nodeId);
      this.clone = regenerateIds(deepClone(original), this.doc.createNodeIdAllocator());
      this.position = { parentId, index: originalIndex + 1 };
    }
    this.doc.attach(this.position!.parentId, this.position!.index, this.clone!);
  }

  undo(): void {
    if (this.clone) this.doc.detach(this.clone.id);
  }
}

export class UpdatePropsCommand implements Command {
  readonly type = 'update-prop';
  private previous: { found: boolean; value: unknown } | null = null;

  constructor(
    private readonly doc: DocInternals,
    private readonly nodeId: string,
    private readonly path: string,
    private readonly value: unknown,
  ) {}

  execute(): void {
    const node = this.doc.nodes.get(this.nodeId);
    if (!node) throw new Error(`node not found: ${this.nodeId}`);
    node.props ??= {};
    if (!this.previous) this.previous = getPath(node.props, this.path);
    setPath(node.props, this.path, this.value);
  }

  undo(): void {
    const node = this.doc.nodes.get(this.nodeId);
    if (!node?.props || !this.previous) return;
    if (this.previous.found) setPath(node.props, this.path, this.previous.value);
    else deletePath(node.props, this.path);
  }
}

export class UpdateStyleCommand implements Command {
  readonly type = 'update-style';
  private previous: { found: boolean; value: unknown } | null = null;

  constructor(
    private readonly doc: DocInternals,
    private readonly nodeId: string,
    private readonly key: string,
    private readonly value: unknown,
  ) {}

  execute(): void {
    const node = this.doc.nodes.get(this.nodeId);
    if (!node) throw new Error(`node not found: ${this.nodeId}`);
    node.style ??= {};
    if (!this.previous) this.previous = getPath(node.style, this.key);
    setPath(node.style, this.key, this.value);
  }

  undo(): void {
    const node = this.doc.nodes.get(this.nodeId);
    if (!node?.style || !this.previous) return;
    if (this.previous.found) setPath(node.style, this.key, this.previous.value);
    else deletePath(node.style, this.key);
  }
}

/** 事件编辑（M5 Action DSL）：整组替换 node.events（V1 仅 tap，整组替换足够简单且可 undo） */
export class UpdateEventsCommand implements Command {
  readonly type = 'update-events';
  private previous: { found: boolean; value: unknown } | null = null;

  constructor(
    private readonly doc: DocInternals,
    private readonly nodeId: string,
    private readonly value: unknown,
  ) {}

  execute(): void {
    const node = this.doc.nodes.get(this.nodeId);
    if (!node) throw new Error(`node not found: ${this.nodeId}`);
    if (!this.previous) {
      this.previous = node.events === undefined ? { found: false, value: undefined } : { found: true, value: node.events };
    }
    if (this.value === null || this.value === undefined) {
      delete node.events;
    } else {
      node.events = deepClone(this.value) as PageNode['events'];
    }
  }

  undo(): void {
    const node = this.doc.nodes.get(this.nodeId);
    if (!node || !this.previous) return;
    if (this.previous.found) node.events = this.previous.value as PageNode['events'];
    else delete node.events;
  }
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function regenerateIds(node: PageNode, allocate: () => string): PageNode {
  node.id = allocate();
  node.children?.forEach((child) => regenerateIds(child, allocate));
  return node;
}
