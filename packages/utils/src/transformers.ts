/**
 * snake↔camel 类型转换工具
 *
 * 本文件提供前后端数据转换的工具函数
 * 处理命名转换（snake_case ↔ camelCase）和类型转换
 */

/**
 * 转换后端响应字段名（snake_case → camelCase）
 *
 * @param data - 后端返回的数据对象
 * @returns 转换后的前端数据对象
 *
 * @example
 * ```typescript
 * const backendData = {
 *   tenant_id: '123',
 *   real_name: 'John',
 *   create_time: '2024-02-23T12:00:00Z'
 * }
 * const frontendData = transformResponse(backendData)
 * // { tenantId: '123', realName: 'John', createTime: '2024-02-23T12:00:00Z' }
 * ```
 */
export function transformResponse<T = any>(data: Record<string, any>): T {
  // typeof null === 'object'，null 须显式透传，否则落进 Object.keys 抛错
  if (data === null || typeof data !== 'object') {
    return data;
  }

  // 处理数组
  if (Array.isArray(data)) {
    return data.map((item) => transformResponse(item)) as any;
  }

  // 处理对象
  return Object.keys(data).reduce((acc, key) => {
    const camelKey = toCamelCase(key);
    const value = data[key];

    // 递归处理嵌套对象
    if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
      acc[camelKey] = Array.isArray(value) ? value.map((item) => transformResponse(item)) : transformResponse(value);
    } else {
      acc[camelKey] = value;
    }

    return acc;
  }, {} as any);
}

/**
 * 转换前端请求字段名（camelCase → snake_case）
 *
 * @param data - 前端数据对象
 * @returns 转换后的后端数据对象
 *
 * @example
 * ```typescript
 * const frontendData = {
 *   tenantId: '123',
 *   realName: 'John',
 *   createTime: '2024-02-23T12:00:00Z'
 * }
 * const backendData = transformRequest(frontendData)
 * // { tenant_id: '123', real_name: 'John', create_time: '2024-02-23T12:00:00Z' }
 * ```
 */
export function transformRequest<T = any>(data: Record<string, any>): T {
  if (data === null || typeof data !== 'object') {
    return data;
  }

  // 处理数组
  if (Array.isArray(data)) {
    return data.map((item) => transformRequest(item)) as any;
  }

  // 处理对象
  return Object.keys(data).reduce((acc, key) => {
    const snakeKey = toSnakeCase(key);
    const value = data[key];

    // 递归处理嵌套对象
    if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
      acc[snakeKey] = Array.isArray(value) ? value.map((item) => transformRequest(item)) : transformRequest(value);
    } else {
      acc[snakeKey] = value;
    }

    return acc;
  }, {} as any);
}

/**
 * Schema node used when an API object mixes fixed DTO properties with dynamic
 * business keys.  `object` converts only declared properties; additional
 * properties are preserved when `additionalProperties` is `preserve`.
 *
 * This is deliberately separate from the legacy recursive transformer: a
 * dynamic Attribute key such as `id_card` or a UUID is data, not a JSON
 * property name owned by the transport layer.
 */
export type TransformSchema =
  | { kind: 'value' }
  | { kind: 'record'; values?: TransformSchema | 'preserve' }
  | { kind: 'array'; items: TransformSchema }
  | {
      kind: 'object';
      properties: Record<string, TransformSchema>;
      additionalProperties?: TransformSchema | 'preserve';
    };

type TransformDirection = 'response' | 'request';

function schemaProperty(schema: Extract<TransformSchema, { kind: 'object' }>, key: string): [string, TransformSchema] | null {
  const direct = schema.properties[key];
  if (direct) return [key, direct];

  const wireKey = toSnakeCase(key);
  const byWire = schema.properties[wireKey];
  return byWire ? [wireKey, byWire] : null;
}

function transformWithSchema(data: unknown, schema: TransformSchema, direction: TransformDirection): unknown {
  if (data === null || data === undefined || schema.kind === 'value') return data;

  if (schema.kind === 'array') {
    return Array.isArray(data) ? data.map((item) => transformWithSchema(item, schema.items, direction)) : data;
  }

  if (schema.kind === 'record') {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
    const values = schema.values;
    if (!values || values === 'preserve') return data;
    return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, transformWithSchema(value, values, direction)]));
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;

  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    const property = schemaProperty(schema, key);
    if (!property) {
      const additional = schema.additionalProperties;
      // Dynamic business identifiers are intentionally left byte-for-byte
      // unchanged.  Unknown values are also opaque unless a value schema was
      // explicitly supplied by the endpoint contract.
      if (Object.prototype.hasOwnProperty.call(output, key)) {
        throw new Error(`Transform schema key collision: ${key}`);
      }
      output[key] = !additional || additional === 'preserve' ? value : transformWithSchema(value, additional, direction);
      continue;
    }

    const [wireKey, propertySchema] = property;
    const outputKey = direction === 'response' ? toCamelCase(wireKey) : toSnakeCase(wireKey);
    if (Object.prototype.hasOwnProperty.call(output, outputKey)) {
      throw new Error(`Transform schema key collision: ${outputKey}`);
    }
    output[outputKey] = transformWithSchema(value, propertySchema, direction);
  }
  return output;
}

/** Convert a response using an explicit DTO/record schema. */
export function transformResponseWithSchema<T = unknown>(data: unknown, schema: TransformSchema): T {
  return transformWithSchema(data, schema, 'response') as T;
}

/** Convert a request using the same schema in the opposite direction. */
export function transformRequestWithSchema<T = unknown>(data: unknown, schema: TransformSchema): T {
  return transformWithSchema(data, schema, 'request') as T;
}

/**
 * 转换为驼峰命名（camelCase）
 *
 * @param str - 输入字符串（snake_case 或 kebab-case）
 * @returns 驼峰命名字符串
 *
 * @example
 * ```typescript
 * toCamelCase('tenant_id')      // 'tenantId'
 * toCamelCase('real_name')      // 'realName'
 * toCamelCase('access_token')   // 'accessToken'
 * ```
 */
export function toCamelCase(str: string): string {
  return str.replace(/([-_][a-z])/g, (group) => group.toUpperCase().replace('-', '').replace('_', ''));
}

/**
 * 转换为下划线命名（snake_case）
 *
 * @param str - 输入字符串（camelCase 或 PascalCase）
 * @returns 下划线命名字符串
 *
 * @example
 * ```typescript
 * toSnakeCase('tenantId')      // 'tenant_id'
 * toSnakeCase('realName')      // 'real_name'
 * toSnakeCase('accessToken')   // 'access_token'
 * ```
 */
export function toSnakeCase(str: string): string {
  return str
    .replace(/([A-Z])/g, '_$1')
    .toLowerCase()
    .replace(/^_/, ''); // 移除开头的下划线
}

/**
 * 格式化时间为 ISO 8601 字符串
 *
 * @param date - Date 对象或时间戳（毫秒）
 * @returns ISO 8601 格式字符串
 *
 * @example
 * ```typescript
 * formatISOString(new Date())           // '2024-02-23T12:34:56.123Z'
 * formatISOString(1708695296123)        // '2024-02-23T12:34:56.123Z'
 * ```
 */
export function formatISOString(date: Date | number): string {
  const d = typeof date === 'number' ? new Date(date) : date;
  return d.toISOString();
}

/**
 * 解析 ISO 8601 字符串为 Date 对象
 *
 * @param dateString - ISO 8601 格式字符串
 * @returns Date 对象
 *
 * @example
 * ```typescript
 * parseISOString('2024-02-23T12:34:56.123Z')  // Date 对象
 * ```
 */
export function parseISOString(dateString: string): Date {
  return new Date(dateString);
}

/**
 * 格式化时间为本地时间字符串
 *
 * @param dateString - ISO 8601 格式字符串或 Date 对象
 * @param locale - 地区代码，默认 'zh-CN'
 * @returns 格式化的时间字符串
 *
 * @example
 * ```typescript
 * formatToLocalTime('2024-02-23T12:34:56Z')  // '2024/2/23 20:34:56'
 * formatToLocalTime(new Date())               // '2024/2/23 20:34:56'
 * ```
 */
export function formatToLocalTime(dateString: string | Date, locale: string = 'zh-CN'): string {
  const date = typeof dateString === 'string' ? new Date(dateString) : dateString;
  return date.toLocaleString(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

/**
 * 将后端 Long ID 转换为前端 string
 *
 * @param id - ID（number 或 string）
 * @returns 字符串格式的 ID
 *
 * @example
 * ```typescript
 * toStringId(1234567890123456789)  // '1234567890123456789'
 * toStringId('1234567890123456789') // '1234567890123456789'
 * ```
 */
export function toStringId(id: number | string | null | undefined): string | undefined {
  if (id === null || id === undefined) {
    return undefined;
  }
  return String(id);
}

/**
 * 批量转换 ID 数组
 *
 * @param ids - ID 数组
 * @returns 字符串格式的 ID 数组
 *
 * @example
 * ```typescript
 * toStringIds([1, 2, 3])  // ['1', '2', '3']
 * ```
 */
export function toStringIds(ids: Array<number | string> | null | undefined): Array<string> | undefined {
  if (!ids) {
    return undefined;
  }
  return ids.map((id) => String(id));
}

/**
 * 安全的 JSON 解析
 *
 * @param jsonString - JSON 字符串
 * @param defaultValue - 解析失败时的默认值
 * @returns 解析后的对象或默认值
 *
 * @example
 * ```typescript
 * safeJsonParse('{"name":"John"}', {})        // { name: 'John' }
 * safeJsonParse('invalid json', null)        // null
 * safeJsonParse('{"name":"John"}', (data) => data) // { name: 'John' }
 * ```
 */
export function safeJsonParse<T = any>(jsonString: string | null | undefined, defaultValue: T | (() => T) = {} as T): T {
  if (!jsonString) {
    return typeof defaultValue === 'function' ? (defaultValue as () => T)() : defaultValue;
  }

  try {
    return JSON.parse(jsonString);
  } catch (error) {
    console.warn('JSON 解析失败:', error);
    return typeof defaultValue === 'function' ? (defaultValue as () => T)() : defaultValue;
  }
}

/**
 * 安全的 JSON 字符串化
 *
 * @param obj - 对象
 * @param defaultValue - 序列化失败时的默认值
 * @returns JSON 字符串或默认值
 *
 * @example
 * ```typescript
 * safeJsonStringify({ name: 'John' }, '{}')    // '{"name":"John"}'
 * safeJsonStringify circularObj, '{}'          // '{}'
 * ```
 */
export function safeJsonStringify(obj: any, defaultValue: string = '{}'): string {
  try {
    return JSON.stringify(obj);
  } catch (error) {
    console.warn('JSON 序列化失败:', error);
    return defaultValue;
  }
}

/**
 * 深度克隆对象
 *
 * @param obj - 对象
 * @returns 克隆后的对象
 *
 * @example
 * ```typescript
 * const original = { name: 'John', nested: { value: 1 } }
 * const cloned = deepClone(original)
 * cloned.nested.value = 2
 * console.log(original.nested.value)  // 1
 * ```
 */
export function deepClone<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }

  if (obj instanceof Date) {
    return new Date(obj.getTime()) as any;
  }

  if (obj instanceof Array) {
    return obj.map((item) => deepClone(item)) as any;
  }

  const clonedObj = {} as Record<string, unknown>;
  for (const key in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      clonedObj[key] = deepClone((obj as Record<string, unknown>)[key]);
    }
  }
  return clonedObj as T;
}

/**
 * 合并对象（深度合并）
 *
 * @param target - 目标对象
 * @param sources - 源对象列表
 * @returns 合并后的对象
 *
 * @example
 * ```typescript
 * const target = { a: 1, b: { c: 2 } }
 * const source = { b: { d: 3 }, e: 4 }
 * deepMerge(target, source)  // { a: 1, b: { c: 2, d: 3 }, e: 4 }
 * ```
 */
export function deepMerge<T extends Record<string, any>>(target: T, ...sources: Array<Partial<T>>): T {
  if (!sources.length) return target;
  const source = sources.shift();

  if (isObject(target) && isObject(source)) {
    for (const key in source) {
      const sourceValue = source[key];
      if (isObject(sourceValue)) {
        const targetValue = target[key];
        const nextTargetValue = isObject(targetValue) ? targetValue : {};
        Object.assign(target, { [key]: deepMerge(nextTargetValue, sourceValue) });
      } else {
        Object.assign(target, { [key]: sourceValue });
      }
    }
  }

  return deepMerge(target, ...sources);
}

/**
 * 检查是否为对象
 *
 * @param item - 任意值
 * @returns 是否为对象
 */
function isObject(item: any): item is Record<string, any> {
  return item && typeof item === 'object' && !Array.isArray(item);
}

/**
 * 清理对象中的空值（null、undefined、空字符串）
 *
 * @param obj - 对象
 * @returns 清理后的对象
 *
 * @example
 * ```typescript
 * cleanEmptyValues({ a: 1, b: null, c: '', d: undefined })
 * // { a: 1 }
 * ```
 */
export function cleanEmptyValues<T extends Record<string, any>>(obj: T): Partial<T> {
  const cleaned: Partial<T> = {};

  for (const key in obj) {
    const value = obj[key];
    if (value !== null && value !== undefined && value !== '') {
      cleaned[key] = value;
    }
  }

  return cleaned;
}

/**
 * 转换查询参数为 URL 查询字符串
 * 自动将 camelCase 参数名转换为 snake_case
 *
 * @param params - 查询参数对象
 * @returns URL 查询字符串
 *
 * @example
 * ```typescript
 * toQueryString({ page: 1, pageSize: 10, keyword: 'test' })
 * // 'page_num=1&page_size=10&keyword=test'
 *
 * toQueryString({ page: 1, filter: null })
 * // 'page_num=1'
 * ```
 */
export function toQueryString(params: Record<string, any>): string {
  const cleaned = cleanEmptyValues(params);

  // camelCase 到 snake_case 的参数名映射
  const paramKeyMap: Record<string, string> = {
    pageNum: 'page_num',
    pageSize: 'page_size',
    userId: 'user_id',
    tenantId: 'tenant_id',
    spaceId: 'space_id',
    roleId: 'role_id',
    applicationId: 'application_id',
    sessionId: 'session_id',
    deviceId: 'device_id',
    searchKey: 'search_key',
    // 添加更多映射...
  };

  // 纯 JS 拼接：weapp 无 URLSearchParams，用它会让所有带参 GET 在发送前就抛错（M12 实测）
  const pairs: Array<string> = [];
  for (const [key, value] of Object.entries(cleaned)) {
    // 转换参数名：如果有映射则使用 snake_case，否则保持原样
    const snakeCaseKey = paramKeyMap[key] || key;

    if (Array.isArray(value)) {
      value.forEach((v) => pairs.push(`${encodeURIComponent(snakeCaseKey)}=${encodeURIComponent(String(v))}`));
    } else {
      pairs.push(`${encodeURIComponent(snakeCaseKey)}=${encodeURIComponent(String(value))}`);
    }
  }

  return pairs.join('&');
}

/**
 * 从 URL 查询字符串解析参数对象
 *
 * @param queryString - URL 查询字符串
 * @returns 参数对象
 *
 * @example
 * ```typescript
 * parseQueryString('page=1&pageSize=10&keyword=test')
 * // { page: '1', pageSize: '10', keyword: 'test' }
 * ```
 */
export function parseQueryString(queryString: string): Record<string, string> {
  // 纯 JS 解析：weapp 无 URLSearchParams（与 toQueryString 同因，M12 实测）
  const result: Record<string, string> = {};

  for (const part of queryString.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const key = eq === -1 ? part : part.slice(0, eq);
    const value = eq === -1 ? '' : part.slice(eq + 1);
    result[decodeURIComponent(key)] = decodeURIComponent(value.replace(/\+/g, ' '));
  }

  return result;
}

/**
 * 格式化文件大小
 *
 * @param bytes - 字节数
 * @param decimals - 小数位数，默认 2
 * @returns 格式化的文件大小字符串
 *
 * @example
 * ```typescript
 * formatBytes(1024)        // '1 KB'
 * formatBytes(1048576)     // '1 MB'
 * formatBytes(1536)        // '1.5 KB'
 * ```
 */
export function formatBytes(bytes: number, decimals: number = 2): string {
  if (bytes === 0) return '0 Bytes';

  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));

  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

/**
 * 格式化数字（添加千位分隔符）
 *
 * @param num - 数字
 * @param locale - 地区代码，默认 'zh-CN'
 * @returns 格式化的数字字符串
 *
 * @example
 * ```typescript
 * formatNumber(1234567)      // '1,234,567'
 * formatNumber(1234.56)      // '1,234.56'
 * ```
 */
export function formatNumber(num: number, locale: string = 'zh-CN'): string {
  return num.toLocaleString(locale);
}

/**
 * 截断文本
 *
 * @param text - 文本
 * @param maxLength - 最大长度
 * @param suffix - 后缀，默认 '...'
 * @returns 截断后的文本
 *
 * @example
 * ```typescript
 * truncateText('Hello World', 5)        // 'Hello...'
 * truncateText('Hello World', 5, '…')   // 'Hello…'
 * ```
 */
export function truncateText(text: string, maxLength: number, suffix: string = '...'): string {
  if (text.length <= maxLength) {
    return text;
  }
  return text.substring(0, maxLength) + suffix;
}

// ============================================================================
// 导出所有工具函数
// ============================================================================

export default {
  transformResponse,
  transformRequest,
  transformResponseWithSchema,
  transformRequestWithSchema,
  toCamelCase,
  toSnakeCase,
  formatISOString,
  parseISOString,
  formatToLocalTime,
  toStringId,
  toStringIds,
  safeJsonParse,
  safeJsonStringify,
  deepClone,
  deepMerge,
  cleanEmptyValues,
  toQueryString,
  parseQueryString,
  formatBytes,
  formatNumber,
  truncateText,
};
