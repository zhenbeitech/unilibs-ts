/**
 * Data Binding（原方案 §22）：V1 仅 `${path}` 字符串模板，禁止 JS 表达式
 * （安全红线：不 eval、不 new Function）。整串恰好是一个 `${path}` 时保留
 * 原始类型（数字/布尔/对象），内嵌模板做字符串插值。
 */
import { getPath } from './paths.js';

export type BindScope = Record<string, unknown>;

const FULL_TEMPLATE = /^\$\{([^}]+)\}$/;
const ANY_TEMPLATE = /\$\{([^}]+)\}/g;

export function bindValue(value: unknown, scope: BindScope): unknown {
  if (typeof value === 'string') {
    const full = FULL_TEMPLATE.exec(value.trim());
    if (full) {
      return getPath(scope, full[1]!.trim()).value;
    }
    return value.replace(ANY_TEMPLATE, (_match, path: string) => {
      const resolved = getPath(scope, path.trim()).value;
      return resolved === undefined || resolved === null ? '' : String(resolved);
    });
  }
  if (Array.isArray(value)) {
    return value.map((item) => bindValue(item, scope));
  }
  if (value !== null && typeof value === 'object') {
    const bound: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      bound[key] = bindValue(item, scope);
    }
    return bound;
  }
  return value;
}
