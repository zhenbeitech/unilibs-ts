/**
 * DocumentModel（原方案 §12/§13）：编辑器唯一事实源。
 * 禁止绕过 Command 修改文档（原方案 §87.5）；zustand 等只存 UI 态（§61）。
 */
import { SCHEMA_VERSION } from '@zhenbei/unilibs-dvml-schema';

import { deepClone, normalizePage } from '../normalizer.js';
import { createBuiltinMaterialRegistry } from '../registry.js';
import { validatePage } from '../validator.js';
import { DuplicateNodeCommand, InsertNodeCommand, MoveNodeCommand, RemoveNodeCommand, UpdateEventsCommand, UpdatePropsCommand, UpdateStyleCommand } from './commands.js';
import { History } from './history.js';
import { SelectionManager } from './selection.js';
import { createNodeIdAllocator } from './ids.js';
import type { DocInternals } from './commands.js';
import type { PageValidationResult } from '../validator.js';
import type { MaterialRegistry } from '../registry.js';
import type { ComponentManifest, NodeStyle, PageDataSource, PageNode, PageSchema, ThemeTokens } from '@zhenbei/unilibs-dvml-schema';

export interface NodeModel {
  readonly id: string;
  readonly type: string;
  getParent: () => NodeModel | null;
  getChildren: () => Array<NodeModel>;
  getProps: () => Record<string, unknown>;
  getStyle: () => NodeStyle;
  getEvents: () => unknown;
  getManifest: () => ComponentManifest | undefined;
}

export type DocumentChangeListener = () => void;

export class DocumentModel {
  private readonly nodes = new Map<string, PageNode>();
  private readonly parents = new Map<string, string | null>();
  private readonly listeners = new Set<DocumentChangeListener>();
  private readonly internals: DocInternals;

  readonly history = new History();
  readonly selection = new SelectionManager();
  private readonly registry: MaterialRegistry;
  private readonly root: PageNode;
  private readonly pageId: string;
  private pageName: string;
  private theme?: ThemeTokens;
  private dataSources: Record<string, PageDataSource> = {};
  private _dirty = false;

  /** 从任意（已粗校）Page JSON 创建；内部先 Normalize */
  static create(input: unknown, registry?: MaterialRegistry): DocumentModel {
    const reg = registry ?? createBuiltinMaterialRegistry();
    return new DocumentModel(normalizePage(input, reg), reg);
  }

  static createEmpty(name: string, registry?: MaterialRegistry): DocumentModel {
    return DocumentModel.create(
      {
        schemaVersion: SCHEMA_VERSION,
        page: { id: 'portal-page', name, root: { id: 'root', type: 'page' } },
      },
      registry,
    );
  }

  private constructor(page: PageSchema, registry: MaterialRegistry) {
    this.registry = registry;
    this.pageId = page.page.id;
    this.pageName = page.page.name;
    this.root = page.page.root;
    this.theme = page.theme ? deepClone(page.theme) : undefined;
    this.dataSources = deepClone(page.dataSources ?? {});
    this.indexSubtree(this.root, null);
    this.internals = {
      root: this.root,
      nodes: this.nodes,
      parents: this.parents,
      detach: (id) => this.detachInternal(id),
      attach: (parentId, index, node) => this.attachInternal(parentId, index, node),
      createNodeIdAllocator: () => this.createNodeIdAllocator(),
    };
  }

  /**
   * 批量分配与当前文档现有节点不冲突的新 id（scaffold/区块插入/复制共用）。
   * 文档 id 随草稿持久化，编辑器重载后进程内计数会归零——分配必须以现有
   * id 全集为准，否则与历史 n-* 撞号，服务端校验直接拒绝保存。
   */
  createNodeIdAllocator(): () => string {
    return createNodeIdAllocator(this.nodes.keys());
  }

  // ---------- 读 ----------

  get id(): string {
    return this.pageId;
  }

  get name(): string {
    return this.pageName;
  }

  get isDirty(): boolean {
    return this._dirty;
  }

  markSaved(): void {
    if (!this._dirty) return;
    this._dirty = false;
    // dirty 复位也是可观察状态变化：不通知的话，依赖 isDirty 的
    // 保存指示（如编辑器头部徽章）会因 React setState 同值 bailout 而永不刷新
    this.emitChange();
  }

  setName(value: string): void {
    this.pageName = value;
    this.applySideEffect();
  }

  getNode(id: string): NodeModel | null {
    const node = this.nodes.get(id);
    return node ? this.toNodeModel(node) : null;
  }

  getRoot(): NodeModel {
    return this.getNode(this.root.id)!;
  }

  /**
   * 插入落点解析：从 fromId（缺省 = 根）出发，向上找最近的拥有 children 能力的节点。
   * 选中叶子时物料应作为其兄弟插入（落进父容器）而非报错；根页面必为容器，故几乎总有解。
   */
  resolveInsertTargetId(fromId?: string | null): string | null {
    let cursor: PageNode | null = (fromId ? this.nodes.get(fromId) : null) ?? this.root;
    while (cursor) {
      if (this.registry.get(cursor.type)?.capabilities.children) return cursor.id;
      const parentId = this.parents.get(cursor.id);
      cursor = parentId ? (this.nodes.get(parentId) ?? null) : null;
    }
    return null;
  }

  getTheme(): ThemeTokens | undefined {
    return this.theme ? deepClone(this.theme) : undefined;
  }

  setTheme(theme: ThemeTokens): void {
    this.theme = deepClone(theme);
    this.applySideEffect();
  }

  /** 页面级数据源只读快照（编辑器「数据」面板用） */
  getDataSources(): Record<string, PageDataSource> {
    return deepClone(this.dataSources);
  }

  /** 整组替换页面数据源（数据源面板保存；侧效应入历史，与 setName/setTheme 同级） */
  setDataSources(sources: Record<string, PageDataSource>): void {
    this.dataSources = deepClone(sources);
    this.applySideEffect();
  }

  toJSON(): PageSchema {
    return {
      schemaVersion: SCHEMA_VERSION,
      page: { id: this.pageId, name: this.pageName, root: deepClone(this.root) },
      ...(this.theme ? { theme: deepClone(this.theme) } : {}),
      dataSources: deepClone(this.dataSources),
    };
  }

  validate(): PageValidationResult {
    return validatePage(this.toJSON(), this.registry);
  }

  // ---------- Command API（原方案 §13 DocumentModel API 同名方法） ----------

  insertNode(parentId: string, node: PageNode, index?: number): void {
    this.ensureContainer(parentId);
    this.apply(new InsertNodeCommand(this.internals, parentId, node, index));
  }

  removeNode(nodeId: string): void {
    if (nodeId === this.root.id) throw new Error('cannot remove root');
    this.apply(new RemoveNodeCommand(this.internals, nodeId));
    this.selection.select(null);
  }

  moveNode(nodeId: string, parentId: string, index: number): void {
    if (nodeId === this.root.id) throw new Error('cannot move root');
    this.ensureContainer(parentId);
    if (this.isDescendant(parentId, nodeId)) {
      throw new Error('cannot move a node into its own subtree');
    }
    this.apply(new MoveNodeCommand(this.internals, nodeId, parentId, index));
  }

  duplicateNode(nodeId: string): string {
    if (nodeId === this.root.id) throw new Error('cannot duplicate root');
    const command = new DuplicateNodeCommand(this.internals, nodeId);
    this.apply(command);
    return command.cloneId!;
  }

  updateProps(nodeId: string, path: string, value: unknown): void {
    this.apply(new UpdatePropsCommand(this.internals, nodeId, path, value));
  }

  updateStyle(nodeId: string, key: string, value: unknown): void {
    this.apply(new UpdateStyleCommand(this.internals, nodeId, key, value));
  }

  /** 整组替换节点 events（null/undefined = 清空）；Inspector action setter 走这里 */
  updateEvents(nodeId: string, events: unknown): void {
    this.apply(new UpdateEventsCommand(this.internals, nodeId, events));
  }

  // ---------- History / 事件 ----------

  get canUndo(): boolean {
    return this.history.canUndo;
  }

  get canRedo(): boolean {
    return this.history.canRedo;
  }

  undo(): void {
    if (!this.history.canUndo) return;
    this.history.undo();
    this.applySideEffect();
  }

  redo(): void {
    if (!this.history.canRedo) return;
    this.history.redo();
    this.applySideEffect();
  }

  /** undo/redo 后选中节点可能已不存在，做一次收敛 */
  private pruneSelection(): void {
    const selected = this.selection.selectedNodeId;
    if (selected && !this.nodes.has(selected)) this.selection.select(null);
    const hovered = this.selection.hoveredNodeId;
    if (hovered && !this.nodes.has(hovered)) this.selection.hover(null);
  }

  /** 选中节点：UI 态但需触发订阅者重渲染（画布/图层/Inspector 联动），不置 dirty */
  selectNode(nodeId: string | null): void {
    this.selection.select(nodeId);
    this.emitChange();
  }

  subscribe(listener: DocumentChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emitChange(): void {
    for (const listener of [...this.listeners]) listener();
  }

  // ---------- 内部 ----------

  private apply(command: Parameters<History['push']>[0]): void {
    command.execute();
    this.history.push(command);
    this.applySideEffect();
  }

  private applySideEffect(): void {
    this.pruneSelection();
    this._dirty = true;
    this.emitChange();
  }

  private ensureContainer(parentId: string): void {
    const parent = this.nodes.get(parentId);
    if (!parent) throw new Error(`parent not found: ${parentId}`);
    const manifest = this.registry.get(parent.type);
    if (!manifest?.capabilities.children) {
      throw new Error(`component "${parent.type}" cannot have children`);
    }
  }

  private isDescendant(candidateId: string, ancestorId: string): boolean {
    let cursor = this.parents.get(candidateId) ?? null;
    while (cursor) {
      if (cursor === ancestorId) return true;
      cursor = this.parents.get(cursor) ?? null;
    }
    return false;
  }

  private detachInternal(id: string): { parentId: string; index: number; node: PageNode } {
    const node = this.nodes.get(id);
    const parentId = this.parents.get(id);
    if (!node || parentId === undefined) throw new Error(`node not found: ${id}`);
    if (parentId === null) throw new Error('cannot detach root');
    const parent = this.nodes.get(parentId);
    const children = parent?.children;
    if (!children) throw new Error(`parent has no children: ${parentId}`);
    const index = children.findIndex((child) => child.id === id);
    children.splice(index, 1);
    this.unindexSubtree(node);
    return { parentId, index, node };
  }

  private attachInternal(parentId: string, index: number, node: PageNode): number {
    const parent = this.nodes.get(parentId);
    if (!parent) throw new Error(`parent not found: ${parentId}`);
    parent.children ??= [];
    const children = parent.children;
    const actual = index < 0 || index > children.length ? children.length : index;
    children.splice(actual, 0, node);
    this.indexSubtree(node, parentId);
    return actual;
  }

  private indexSubtree(node: PageNode, parentId: string | null): void {
    // 重复 id 会让 nodes 映射静默覆盖、选中/移动全部错乱：fail fast 而非带病运行
    if (this.nodes.has(node.id)) throw new Error(`节点 id 重复: ${node.id}`);
    this.nodes.set(node.id, node);
    this.parents.set(node.id, parentId);
    node.children?.forEach((child) => this.indexSubtree(child, node.id));
  }

  private unindexSubtree(node: PageNode): void {
    this.nodes.delete(node.id);
    this.parents.delete(node.id);
    node.children?.forEach((child) => this.unindexSubtree(child));
  }

  private toNodeModel(node: PageNode): NodeModel {
    return {
      id: node.id,
      type: node.type,
      getParent: () => {
        const parentId = this.parents.get(node.id);
        return parentId ? (this.getNode(parentId) ?? null) : null;
      },
      getChildren: () => (node.children ?? []).map((child) => this.toNodeModel(child)),
      getProps: () => node.props ?? {},
      getStyle: () => node.style ?? {},
      getEvents: () => node.events ?? {},
      getManifest: () => this.registry.get(node.type),
    };
  }
}
