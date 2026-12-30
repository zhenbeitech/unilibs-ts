import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE as DEFAULT_SIZE,
  MAX_PAGE_SIZE as MAX_SIZE,
  type PageResult,
  type PaginationMeta,
  type CursorPage,
  type CountResult,
} from '@zhenbei/unilibs-rest';
export { DEFAULT_PAGE, DEFAULT_SIZE, MAX_SIZE, type PageResult, type PaginationMeta, type CursorPage, type CountResult };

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
  return typeof meta['total'] === 'number' && typeof meta['size'] === 'number' && typeof meta['page'] === 'number' && typeof meta['pages'] === 'number';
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
