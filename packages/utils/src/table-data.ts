/**
 * 表格数据安全访问工具
 *
 * 提供 safeTableData() 包装函数，确保数据在访问时不会导致崩溃
 */

/**
 * 安全的表格数据获取
 * @param data - 原始数据（可能为 undefined）
 * @returns 安全的数据（如果 data 为空返回空数组）
 */
export function safeTableData<T extends object>(data?: Array<T>): Array<T> {
  // 如果数据为空或不是数组，返回空数组
  if (!data || !Array.isArray(data)) {
    console.warn('[safeTableData] data is not a valid array:', data);
    return [];
  }

  // 检查每个对象的基本字段
  const validatedData = data.map((item) => {
    // 确保每个对象都有 id 字段
    if (!('id' in item) || !(item as { id?: unknown }).id) {
      console.warn(`[safeTableData] item missing id:`, item);
      return { ...item, id: generateId() };
    }
    return item;
  });

  return validatedData;
}

/**
 * 生成唯一 ID
 */
function generateId(): string {
  return 'id-' + Math.random().toString(36).substring(2, 15);
}
