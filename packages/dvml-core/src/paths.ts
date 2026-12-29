/** props 的点分路径读写（如 "items.0.image"），供 update-prop/update-style Command 使用 */

export interface PathLookup {
  found: boolean;
  value: unknown;
}

export function getPath(source: Record<string, unknown>, path: string): PathLookup {
  let cursor: unknown = source;
  for (const segment of path.split('.').filter(Boolean)) {
    if (cursor === null || typeof cursor !== 'object') {
      return { found: false, value: undefined };
    }
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return { found: cursor !== undefined, value: cursor };
}

export function setPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const segments = path.split('.').filter(Boolean);
  if (segments.length === 0) return;
  let cursor: Record<string, unknown> = target;
  for (let i = 0; i < segments.length - 1; i += 1) {
    const key = segments[i]!;
    const next = cursor[key];
    if (next === null || typeof next !== 'object') {
      const childIsArrayKey = /^\d+$/.test(segments[i + 1]!) || segments[i + 1] === '-';
      const created: Record<string, unknown> | Array<unknown> = childIsArrayKey ? [] : {};
      cursor[key] = created;
      cursor = created as Record<string, unknown>;
    } else {
      // 数组也是合法中间容器（如 /page/root/children/0/…），直接下钻
      cursor = next as Record<string, unknown>;
    }
  }
  const lastKey = segments[segments.length - 1]!;
  // '-' = JSON Pointer 追加语义（RFC 6901 add 到数组末尾）
  if (lastKey === '-' && Array.isArray(cursor)) {
    cursor.push(value);
    return;
  }
  cursor[lastKey] = value;
}

export function deletePath(target: Record<string, unknown>, path: string): void {
  const segments = path.split('.').filter(Boolean);
  if (segments.length === 0) return;
  let cursor: unknown = target;
  for (let i = 0; i < segments.length - 1; i += 1) {
    if (cursor === null || typeof cursor !== 'object') return;
    cursor = (cursor as Record<string, unknown>)[segments[i]!];
  }
  if (cursor === null || typeof cursor !== 'object') return;
  const lastKey = segments[segments.length - 1]!;
  // 数组按位删除（splice 收口），对象按键删除；避免 delete 数组下标留洞序列化成 null
  if (Array.isArray(cursor) && /^\d+$/.test(lastKey)) {
    cursor.splice(Number(lastKey), 1);
    return;
  }
  delete (cursor as Record<string, unknown>)[lastKey];
}
