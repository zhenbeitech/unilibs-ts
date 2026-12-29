import type { PageNode, PageSchema } from '@zhenbei/unilibs-dvml-schema';

import type { MaterialRegistry } from './registry.js';

export type IdGenerator = () => string;

export interface NormalizeOptions {
  generateId?: IdGenerator;
}

/**
 * Normalizer（原方案 §35）：任何 Page JSON 进入 Runtime/编辑器前必须 Normalize——
 * 补 id、补 props 默认值（取自物料 propsSchema 的 default）、容器补空 children，
 * 产出 canonical 结构。输入必须已经过结构粗校（存在 page.root）。
 */
export function normalizePage(input: unknown, registry: MaterialRegistry, options: NormalizeOptions = {}): PageSchema {
  const page = deepClone(input) as PageSchema | null;
  if (!page || typeof page !== 'object' || !page.page || typeof page.page !== 'object' || !page.page.root) {
    throw new Error('DVML normalize failed: page.root missing');
  }
  const generateId = options.generateId ?? defaultGenerateId;
  normalizeNode(page.page.root, registry, generateId);
  return page;
}

let sequence = 0;

function defaultGenerateId(): string {
  sequence += 1;
  return `n-${sequence.toString(36)}`;
}

export function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function normalizeNode(node: PageNode, registry: MaterialRegistry, generateId: IdGenerator): void {
  if (typeof node.id !== 'string' || node.id.length === 0) {
    node.id = generateId();
  }
  if (!node.props || typeof node.props !== 'object' || Array.isArray(node.props)) {
    node.props = {};
  }
  applyPropDefaults(node, registry);

  const manifest = registry.get(node.type);
  if (manifest?.capabilities?.children) {
    if (!Array.isArray(node.children)) {
      node.children = [];
    }
    // 非 object 子节点（稀疏洞经深拷贝变 null 等脏数据）剔除而非崩溃（M10 联调发现）
    node.children = node.children.filter(
      (child): child is PageNode => !!child && typeof child === 'object',
    );
    node.children.forEach((child) => normalizeNode(child, registry, generateId));
  }
}

function applyPropDefaults(node: PageNode, registry: MaterialRegistry): void {
  const manifest = registry.get(node.type);
  if (!manifest) return;
  const properties = (manifest.propsSchema['properties'] ?? {}) as Record<string, { default?: unknown }>;
  for (const [prop, propSchema] of Object.entries(properties)) {
    if (node.props![prop] === undefined && propSchema && typeof propSchema === 'object' && 'default' in propSchema) {
      node.props![prop] = deepClone(propSchema.default);
    }
  }
}
