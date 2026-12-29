import { compilePropsValidator, isValidRouteTarget, validatePageJson } from '@zhenbei/unilibs-dvml-schema';
import type { ComponentManifest, ThemeTokens } from '@zhenbei/unilibs-dvml-schema';

import type { MaterialRegistry } from './registry.js';

/** 单页节点上限（原方案 §60：single page < 500 nodes） */
export const MAX_NODES = 500;

/** Style 白名单（原方案 §25：只做跨端公共属性，禁任意 CSS） */
export const STYLE_PROPS: ReadonlySet<string> = new Set([
  'width',
  'height',
  'margin',
  'padding',
  'background',
  'border',
  'radius',
  'color',
  'fontSize',
  'fontWeight',
  'textAlign',
  'justifyContent',
  'alignItems',
  'display',
  'flexDirection',
  'gap',
  'position',
]);

export interface PageValidationIssue {
  /** 1=JSON Schema（协议结构） 2=树结构（父子 capability/重复 id） 3=语义（物料/样式/主题引用） */
  layer: 1 | 2 | 3;
  code: string;
  message: string;
  nodeId?: string;
}

export interface PageValidationResult {
  ok: boolean;
  issues: Array<PageValidationIssue>;
}

interface NodeLike {
  id?: unknown;
  type?: unknown;
  props?: unknown;
  style?: unknown;
  data?: unknown;
  events?: unknown;
  children?: unknown;
}

/**
 * 三层校验（原方案 §34）。编辑器保存、服务端发布路径共用同一套语义；
 * 服务端只信任这里的结论，不信任前端（原方案 §39）。
 */
export function validatePage(input: unknown, registry: MaterialRegistry): PageValidationResult {
  const issues: Array<PageValidationIssue> = [];

  const schemaResult = validatePageJson(input);
  if (!schemaResult.ok) {
    for (const issue of schemaResult.issues) {
      issues.push({ layer: 1, code: 'SCHEMA', message: `${issue.path}: ${issue.message}` });
    }
  }

  const page = input as { page?: { root?: unknown; name?: unknown }; theme?: ThemeTokens; dataSources?: unknown } | null;
  const root = page?.page?.root;
  const dataSources = readDataSourceKeys(page?.dataSources);
  validateDataSourceDefinitions(page?.dataSources, issues);
  if (root && typeof root === 'object') {
    const seenIds = new Set<string>();
    let count = 0;
    const visit = (node: NodeLike, parentId: string | null): void => {
      count += 1;
      if (count > MAX_NODES) {
        issues.push({ layer: 3, code: 'TOO_MANY_NODES', message: `页面节点数超过上限 ${MAX_NODES}` });
        return;
      }
      const nodeId = typeof node.id === 'string' ? node.id : '';
      if (seenIds.has(nodeId)) {
        issues.push({ layer: 2, code: 'DUPLICATE_ID', message: `节点 id 重复: ${nodeId}`, nodeId });
      }
      seenIds.add(nodeId);

      const manifest = typeof node.type === 'string' ? registry.get(node.type) : undefined;
      if (!manifest) {
        issues.push({
          layer: 3,
          code: 'UNKNOWN_TYPE',
          message: `未知组件类型: ${String(node.type)}`,
          nodeId,
        });
      }

      if (manifest && !manifest.capabilities.children && Array.isArray(node.children) && node.children.length > 0) {
        issues.push({
          layer: 2,
          code: 'CHILDREN_NOT_ALLOWED',
          message: `组件 ${node.type} 不允许拥有子节点`,
          nodeId,
        });
      }

      validateProps(node, manifest, nodeId, issues);
      validateStyle(node, manifest, page?.theme, nodeId, issues);
      validateData(node, dataSources, nodeId, issues);
      validateEvents(node, nodeId, issues);

      if (Array.isArray(node.children)) {
        for (const child of node.children) {
          if (child && typeof child === 'object') {
            visit(child as NodeLike, nodeId);
          }
        }
      }
      void parentId;
    };
    visit(root as NodeLike, null);
  }

  return { ok: issues.length === 0, issues };
}

function validateProps(node: NodeLike, manifest: ComponentManifest | undefined, nodeId: string, issues: Array<PageValidationIssue>): void {
  if (!manifest || !node.props || typeof node.props !== 'object') return;
  try {
    const result = compilePropsValidator(manifest.type, manifest.propsSchema)(node.props);
    for (const issue of result.issues) {
      issues.push({
        layer: 3,
        code: 'INVALID_PROPS',
        message: `组件 ${node.type} 属性不合法 ${issue.path}: ${issue.message}`,
        nodeId,
      });
    }
  } catch {
    // propsSchema 本身不合法由物料契约测试暴露，这里不拦渲染
  }
}

function validateStyle(node: NodeLike, manifest: ComponentManifest | undefined, theme: ThemeTokens | undefined, nodeId: string, issues: Array<PageValidationIssue>): void {
  if (!node.style || typeof node.style !== 'object') return;
  const allowed = manifest?.capabilities?.style;
  for (const [key, value] of Object.entries(node.style as Record<string, unknown>)) {
    if (!STYLE_PROPS.has(key)) {
      issues.push({ layer: 3, code: 'UNKNOWN_STYLE', message: `样式键不在跨端白名单: ${key}`, nodeId });
      continue;
    }
    if (allowed && !allowed.includes(key)) {
      issues.push({
        layer: 3,
        code: 'STYLE_NOT_ALLOWED',
        message: `组件 ${node.type ?? ''} 未声明样式 ${key}`,
        nodeId,
      });
    }
    if (typeof value === 'string' && value.startsWith('$theme.')) {
      if (!resolveThemeRef(value, theme)) {
        issues.push({ layer: 3, code: 'THEME_REF_MISSING', message: `主题 token 不存在: ${value}`, nodeId });
      }
    }
  }
}

function resolveThemeRef(ref: string, theme: ThemeTokens | undefined): boolean {
  if (!theme) return false;
  const [, group, key] = ref.split('.');
  if (!group || !key) return false;
  const bucket = (theme as Record<string, Record<string, unknown> | undefined>)[group];
  return bucket !== undefined && key in bucket;
}

type DataSourceMap = Record<string, { type?: unknown } | undefined>;

function readDataSourceKeys(input: unknown): DataSourceMap {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  return input as DataSourceMap;
}

/**
 * 页面级数据源定义：类型必须可识别（Layer1 结构已由 JSON Schema 把关，这里拦未知 type）。
 * 可识别集合 = 引擎端内真实解析的类型（contentFeed/productFeed）；request 为端内
 * 直连的外部数据，引擎不做代请求，画布校验同样按未知类型拦（服务端发布路径同语义）。
 */
const KNOWN_DATASOURCE_TYPES: ReadonlySet<string> = new Set(['contentFeed', 'productFeed']);

function validateDataSourceDefinitions(input: unknown, issues: Array<PageValidationIssue>): void {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return;
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    const type = (value as { type?: unknown } | null)?.type;
    if (typeof type !== 'string' || !KNOWN_DATASOURCE_TYPES.has(type)) {
      issues.push({
        layer: 3,
        code: 'UNKNOWN_DATASOURCE_TYPE',
        message: `数据源 ${key} 类型不可识别: ${String(type)}`,
      });
    }
  }
}

/** node.data.source 必须引用页面级 dataSources 已声明的键（原方案 §21 绑定契约） */
function validateData(node: NodeLike, dataSources: DataSourceMap, nodeId: string, issues: Array<PageValidationIssue>): void {
  if (!node.data || typeof node.data !== 'object') return;
  const source = (node.data as { source?: unknown }).source;
  if (typeof source === 'string' && !(source in dataSources)) {
    issues.push({
      layer: 3,
      code: 'MISSING_DATASOURCE',
      message: `数据源未定义: ${source}`,
      nodeId,
    });
  }
}

/** events.tap：结构走 Layer1（action schema $ref），这里拦 navigate 目标不在路由注册表 */
function validateEvents(node: NodeLike, nodeId: string, issues: Array<PageValidationIssue>): void {
  if (!node.events || typeof node.events !== 'object') return;
  const tap = (node.events as { tap?: unknown }).tap;
  if (!tap || typeof tap !== 'object') return;
  const action = tap as { type?: unknown; target?: unknown };
  if (action.type === 'navigate' && !isValidRouteTarget(action.target)) {
    issues.push({
      layer: 3,
      code: 'INVALID_ROUTE',
      message: `跳转目标不在路由注册表（dvml:{pageKey} / app:/pages/… / http(s)）: ${String(action.target)}`,
      nodeId,
    });
  }
}
