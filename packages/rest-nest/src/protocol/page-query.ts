import { BadRequestException } from '@nestjs/common';
// query
import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, Pages } from '@zhenbei/unilibs-rest';

/**
 * PageQuery 解析（REST_API_STANDARD §四）：
 *
 * - page：1-based，默认 1；<1 钳到 1；非整数 → 400
 * - size：默认 20；>100 钳到 100 不报错；非整数 → 400
 * - sort：逗号分隔多字段、`-` 前缀降序（`sort=created_at,-name`）；
 *   selector 白名单由各资源 adapter 自行校验（基座只做结构解析）
 * - q：自由文本搜索（服务端定义命中字段集，不进 RSQL）；空白视为未传
 * - filter：RSQL 子集原文（经 parseRsql 按资源白名单解析）；空白视为未传
 */
export interface SortTerm {
  field: string;
  direction: 'asc' | 'desc';
}

export interface PageQuery {
  /** 已钳制的页码（1-based） */
  page: number;
  /** 已钳制的每页数量 */
  size: number;
  /** 排序（未传则 absent，端点落各自的默认排序） */
  sort?: SortTerm[];
  /** 自由文本搜索词（空白视为未传） */
  q?: string;
  /** RSQL filter 原文（空白视为未传） */
  filter?: string;
}

/** express query 值形态（string | string[] | ParsedQs）宽松读法：数组取首值 */
type RawQuery = Record<string, unknown>;

function readParam(query: RawQuery, key: string): string | undefined {
  const raw: unknown = query[key];
  if (raw === undefined || raw === null) {
    return undefined;
  }
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === undefined || value === null) {
    return undefined;
  }
  return typeof value === 'string' ? value : String(value);
}

/** 整数参数解析：空白（`?page=` 空串）视为未传；非整数（含小数/非数字）→ 400 */
function readIntParam(query: RawQuery, key: string): number | undefined {
  const raw = readParam(query, key);
  if (raw === undefined) {
    return undefined;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (!/^-?\d+$/.test(trimmed)) {
    throw new BadRequestException(`${key} 需为整数`);
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) {
    throw new BadRequestException(`${key} 超出安全整数范围`);
  }
  return value;
}

/** 自由文本参数：空白视为未传 */
function readFreeText(query: RawQuery, key: string): string | undefined {
  const raw = readParam(query, key);
  if (raw === undefined) {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** sort 结构解析：`-` 前缀降序；空段跳过；全空 → 未传 */
function parseSort(raw: string | undefined): SortTerm[] | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const terms = raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .map<SortTerm>((part) => (part.startsWith('-') ? { field: part.slice(1).trim(), direction: 'desc' } : { field: part, direction: 'asc' }))
    .filter((term) => term.field.length > 0);
  return terms.length > 0 ? terms : undefined;
}

/**
 * 解析分页与查询协议参数（controller `@Query()` 直传即可）
 *
 * @example
 * ```typescript
 * @Get()
 * list(@Query() query: Record<string, unknown>) {
 *   const { page, size, sort, q, filter } = parsePageQuery(query);
 * }
 * ```
 */
export function parsePageQuery(query: RawQuery): PageQuery {
  const rawPage = readIntParam(query, 'page');
  const rawSize = readIntParam(query, 'size');

  const result: PageQuery = {
    page: rawPage === undefined ? DEFAULT_PAGE : Pages.clampPage(rawPage),
    size: rawSize === undefined ? DEFAULT_PAGE_SIZE : Pages.clampSize(rawSize),
  };

  const sort = parseSort(readParam(query, 'sort'));
  if (sort) {
    result.sort = sort;
  }
  const q = readFreeText(query, 'q');
  if (q !== undefined) {
    result.q = q;
  }
  const filter = readFreeText(query, 'filter');
  if (filter !== undefined) {
    result.filter = filter;
  }
  return result;
}
