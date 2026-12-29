/**
 * Patch DSL（原方案 §42-45，M8/V3：AI 只走 Patch）：受限四操作，
 * 指针限定在 /page/root 子树与 /theme——AI 不可触碰 schemaVersion/page.id/page.name
 * 等页面身份字段，更不可能执行表达式（安全红线，不 eval）。
 */
import { normalizePage } from './normalizer.js';
import { deletePath, getPath, setPath } from './paths.js';
import { createBuiltinMaterialRegistry } from './registry.js';
import { validatePage } from './validator.js';
import type { MaterialRegistry } from './registry.js';

export type PatchOp = 'add' | 'remove' | 'replace' | 'move';

export interface PatchOperation {
  op: PatchOp;
  /** JSON Pointer（RFC 6901），如 /page/root/children/0/props/text */
  path: string;
  /** add/replace 的新值；move 时为空 */
  value?: unknown;
  /** move 的目标指针 */
  to?: string;
}

export interface DvmlPatch {
  ops: Array<PatchOperation>;
}

export interface PatchApplyResult {
  ok: boolean;
  /** 应用成功时的规范页面（已 normalize），调用方仍应跑 validatePage */
  page?: unknown;
  errors: Array<string>;
}

const ALLOWED_PREFIXES = ['/page/root', '/theme'];
const MAX_OPS = 100;

function pointerAllowed(path: string): boolean {
  return ALLOWED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/**
 * 数字索引超过数组当前长度会在直接赋值时产生稀疏洞，深拷贝后洞变 null、
 * 归一化阶段崩溃（M10 真浏览器联调发现）——在写路径前拒绝。
 * add 允许 idx === length（追加语义）；replace/move 目标必须已存在。
 */
function arrayIndexOutOfBounds(document: Record<string, unknown>, segments: Array<string>, allowAppend: boolean): string | null {
  let cursor: unknown = document;
  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i]!;
    if (Array.isArray(cursor) && /^\d+$/.test(segment)) {
      const index = Number(segment);
      if (index > cursor.length || (!allowAppend && index >= cursor.length)) {
        return `数组索引越界（长度 ${cursor.length}）: /${segments.slice(0, i + 1).join('/')}`;
      }
    }
    if (cursor === null || typeof cursor !== 'object') {
      return null;
    }
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return null;
}

/** '/page/root/children/0' → ['page','root','children','0']；空段（结尾 /）拒绝 */
function pointerSegments(path: string): Array<string> | null {
  if (!path.startsWith('/')) return null;
  const segments = path
    .slice(1)
    .split('/')
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'));
  if (segments.some((segment) => segment === '')) return null;
  return segments;
}

export function applyPatch(input: unknown, patch: DvmlPatch, registry?: MaterialRegistry): PatchApplyResult {
  if (!patch || !Array.isArray(patch.ops) || patch.ops.length === 0) {
    return { ok: false, errors: ['Patch 缺少 ops 或为空'] };
  }
  if (patch.ops.length > MAX_OPS) {
    return { ok: false, errors: [`单次 Patch 操作数超过 ${MAX_OPS}`] };
  }

  let document: Record<string, unknown>;
  try {
    document = JSON.parse(JSON.stringify(input)) as Record<string, unknown>;
  } catch {
    return { ok: false, errors: ['页面 JSON 不可解析'] };
  }

  const errors: Array<string> = [];
  const effectiveRegistry = registry ?? createBuiltinMaterialRegistry();

  for (const [index, operation] of patch.ops.entries()) {
    const tag = `ops[${index}]`;
    if (!operation || typeof operation.path !== 'string') {
      errors.push(`${tag}: 缺少 path`);
      continue;
    }
    if (!pointerAllowed(operation.path)) {
      errors.push(`${tag}: 指针越权（仅允许 /page/root 子树与 /theme）: ${operation.path}`);
      continue;
    }
    if (operation.to !== undefined && !pointerAllowed(operation.to)) {
      errors.push(`${tag}: 目标指针越权: ${operation.to}`);
      continue;
    }

    const segments = pointerSegments(operation.path);
    if (!segments) {
      errors.push(`${tag}: path 非法 JSON Pointer: ${operation.path}`);
      continue;
    }

    switch (operation.op) {
      case 'add':
      case 'replace': {
        if (operation.value === undefined) {
          errors.push(`${tag}: ${operation.op} 缺少 value`);
          continue;
        }
        const boundsError = arrayIndexOutOfBounds(document, segments, operation.op === 'add');
        if (boundsError) {
          errors.push(`${tag}: ${boundsError}`);
          continue;
        }
        setPath(document, segments.join('.'), operation.value);
        break;
      }
      case 'remove': {
        deletePath(document, segments.join('.'));
        break;
      }
      case 'move': {
        if (typeof operation.to !== 'string') {
          errors.push(`${tag}: move 缺少 to`);
          continue;
        }
        const toSegments = pointerSegments(operation.to);
        if (!toSegments) {
          errors.push(`${tag}: to 非法 JSON Pointer: ${operation.to}`);
          continue;
        }
        const current = getPath(document, segments.join('.'));
        if (!current.found) {
          errors.push(`${tag}: move 源不存在: ${operation.path}`);
          continue;
        }
        const toBoundsError = arrayIndexOutOfBounds(document, toSegments, true);
        if (toBoundsError) {
          errors.push(`${tag}: ${toBoundsError}`);
          continue;
        }
        deletePath(document, segments.join('.'));
        setPath(document, toSegments.join('.'), current.value);
        break;
      }
      default:
        errors.push(`${tag}: op 不在白名单（add/remove/replace/move）: ${String((operation as { op?: unknown }).op)}`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  try {
    const normalized = normalizePage(document, effectiveRegistry);
    const validation = validatePage(normalized, effectiveRegistry);
    if (!validation.ok) {
      return { ok: false, errors: validation.issues.map((issue) => `${issue.code}: ${issue.message}`) };
    }
    return { ok: true, page: normalized, errors: [] };
  } catch (error) {
    return { ok: false, errors: [error instanceof Error ? error.message : 'Patch 应用失败'] };
  }
}
