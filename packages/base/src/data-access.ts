/**
 * 数据访问安全工具函数
 *
 * 用于防止 "Cannot read properties of undefined" 错误
 */

/**
 * 安全的数组访问 - 确保 data 存在且是数组
 */
export function safeMap<T, TOutput>(data: Array<T> | undefined, mapper: (item: T, index: number) => TOutput, defaultValue: Array<TOutput>): Array<TOutput> {
  if (!data || !Array.isArray(data)) {
    console.warn('[safeMap] data is not a valid array:', data);
    return defaultValue;
  }
  return data.map(mapper);
}

/**
 * 安全的对象访问 - 确保 obj 存在
 */
export function safeGet<T extends object, TKey extends keyof T>(obj: T | undefined, key: TKey, defaultValue: T[TKey]): T[TKey] {
  if (!obj) {
    console.warn(`[safeGet] object is undefined, key: ${String(key)}`);
    return defaultValue;
  }
  return obj[key];
}

/**
 * 安全获取数组 - 确保 data 存在且是数组
 */
export function safeArray<T>(data: Array<T> | undefined): Array<T> {
  if (!data || !Array.isArray(data)) {
    console.warn('[safeArray] data is not a valid array:', data);
    return [];
  }
  return data;
}

/**
 * 安全的表格数据获取 - 确保 data.records 存在
 */
export function safeTableData<T>(data: { records?: Array<T> } | undefined): Array<T> {
  if (!data || !data.records) {
    console.warn('[safeTableData] data.records is not available');
    return [];
  }
  return safeArray(data.records);
}

/**
 * 安全的角色选项获取 - 确保 roles 数据可用
 */
export function safeRoleOptions<T>(roles: Array<T> | undefined, mapper: (role: T) => { label: string; value: string }): Array<{ label: string; value: string }> {
  if (!roles || !Array.isArray(roles)) {
    console.warn('[safeRoleOptions] roles is not a valid array:', roles);
    return [];
  }
  return roles.map(mapper);
}
