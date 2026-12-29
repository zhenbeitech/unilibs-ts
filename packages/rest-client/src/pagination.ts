/**
 * 分页协议消费件（正本 REST_API_STANDARD §四.4/§四.5/§六.2/§六.3；R5 定标
 * 分页元数据字段 page——与请求参数同名，旧 current 形态已退役）。
 *
 * 前端是消费侧：信封类型 + 结构守卫 + 派生助手 + 参数钳制（与服务端同口径）。
 * 信封构造门面（Go pagination.Of/Slice、Kotlin Pages）归服务端，本包不产信封。
 */

/** 分页元数据：pages = ⌈total/size⌉；page 是当前页（R5：current → page） */
export interface PaginationMeta {
  total: number;
  size: number;
  page: number;
  pages: number;
}

/** offset 模式列表响应的唯一信封（与 cursor 模式同键名，客户端统一读 .data） */
export interface PageResult<T> {
  data: T[];
  pagination: PaginationMeta;
}

/** cursor 模式信封（可选件，默认不启用）：next_cursor 显式 null = 到底；cursor 不透明，禁止解析 */
export interface CursorPage<T> {
  data: T[];
  next_cursor: string | null;
}

/** 计数响应信封（{"count":N}） */
export interface CountResult {
  count: number;
}

/** 分页参数缺省与上限（与服务端同口径：page 1-based 缺省 1；size 缺省 20 上限 100，越界钳制不报错） */
export const DEFAULT_PAGE = 1;
export const DEFAULT_SIZE = 20;
export const MAX_SIZE = 100;

/** 钳制页码：非有限数/非整数取整后 <1 → 1（词法非法 400 归服务端解析，构造侧只钳制） */
export function clampPage(page: number): number {
  if (!Number.isFinite(page)) return DEFAULT_PAGE;
  const value = Math.floor(page);
  return value < 1 ? DEFAULT_PAGE : value;
}

/** 钳制页大小：<1 → 20；>100 → 100（Go pagination.ClampSize 同款） */
export function clampSize(size: number): number {
  if (!Number.isFinite(size)) return DEFAULT_SIZE;
  const value = Math.floor(size);
  if (value < 1) return DEFAULT_SIZE;
  if (value > MAX_SIZE) return MAX_SIZE;
  return value;
}

function isPlainObject(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw);
}

/** 结构判别：{data, pagination{total,size,page,pages}}（R5 page 字段；current 形态不认） */
export function isPageResult(raw: unknown): raw is PageResult<unknown> {
  if (!isPlainObject(raw) || !Array.isArray(raw['data'])) return false;
  const meta = raw['pagination'];
  if (!isPlainObject(meta)) return false;
  return (
    typeof meta['total'] === 'number' &&
    typeof meta['size'] === 'number' &&
    typeof meta['page'] === 'number' &&
    typeof meta['pages'] === 'number'
  );
}

/** 结构判别：{data, next_cursor}（next_cursor 显式 null = 到底，键缺席不认） */
export function isCursorPage(raw: unknown): raw is CursorPage<unknown> {
  if (!isPlainObject(raw) || !Array.isArray(raw['data'])) return false;
  const cursor = raw['next_cursor'];
  return cursor === null || typeof cursor === 'string';
}

/** 结构判别：{"count":N} */
export function isCountResult(raw: unknown): raw is CountResult {
  return isPlainObject(raw) && typeof raw['count'] === 'number';
}

/** offset 模式是否还有下一页（派生字段不进契约，客户端自行推导——正本 §六.1） */
export function hasNextPage(meta: PaginationMeta): boolean {
  return meta.page < meta.pages;
}

/** cursor 模式是否还有下一页（显式 null = 到底） */
export function hasNextCursor(page: CursorPage<unknown>): boolean {
  return page.next_cursor !== null;
}

/** ProTable 分页状态（R5 page → ProTable current；与 utils proTableToStandardParams 互为反向，纯形状映射零 antd 依赖） */
export function toProTablePagination(meta: PaginationMeta): {
  current: number;
  pageSize: number;
  total: number;
} {
  return { current: meta.page, pageSize: meta.size, total: meta.total };
}
