/**
 * HTTP 响应边界不能暴露数据库内部 BigInt ID。
 *
 * - 业务记录带 uuid 时，兼容性字段 id 始终映射为 uuid。
 * - 其他 BigInt 字段默认删除，避免 tenantId/agentId 等内部外键泄漏。
 */
export function transformBigIntToString(obj: unknown): unknown {
  if (typeof obj === 'bigint') return obj.toString();
  if (obj instanceof Date) return obj;
  if (Array.isArray(obj)) {
    return obj.map((item) => transformBigIntToString(item));
  }

  if (obj instanceof Object && typeof obj === 'object') {
    const record = obj as Record<string, unknown>;
    const hasPublicUuid = typeof record.uuid === 'string';

    for (const key of Object.keys(record)) {
      const value = record[key];

      if (typeof value === 'bigint') {
        if (key === 'id' && hasPublicUuid) {
          record[key] = record.uuid;
        } else {
          delete record[key];
        }
      } else if (value instanceof Date) {
        continue;
      } else if (typeof value === 'object' && value !== null) {
        record[key] = transformBigIntToString(value);
      }
    }
  }

  return obj;
}
