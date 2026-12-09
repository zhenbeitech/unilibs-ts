import { BadRequestException } from '@nestjs/common';
import { PAGINATION } from './pagination-constants.ts';

/**
 * cursor 模式查询参数解析（REST_API_STANDARD §四.5，可选、默认不启用）：
 *
 * - limit：缺省/空白 → 20；>100 钳到 100；<1 → 20（钳制不报错）；非整数 → 400
 *   （缺省/上限与 §四.4 page 模式分页 size 同源：PAGINATION.DEFAULT_PAGE_SIZE / MAX_PAGE_SIZE）
 * - cursor：不透明游标原文；空白视为未传
 * - 游标的生成/编码由资源端点自理；启用与否由端点决定
 */
export interface CursorQuery {
  limit: number;
  cursor?: string;
}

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

export function parseCursorQuery(query: RawQuery): CursorQuery {
  const rawLimit = readParam(query, 'limit');
  let limit: number = PAGINATION.DEFAULT_PAGE_SIZE;
  if (rawLimit !== undefined && rawLimit.trim().length > 0) {
    const trimmed = rawLimit.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      throw new BadRequestException('limit 需为整数');
    }
    const value = Number(trimmed);
    if (!Number.isSafeInteger(value)) {
      throw new BadRequestException('limit 超出安全整数范围');
    }
    if (value >= 1 && value <= PAGINATION.MAX_PAGE_SIZE) {
      limit = value;
    } else if (value > PAGINATION.MAX_PAGE_SIZE) {
      limit = PAGINATION.MAX_PAGE_SIZE;
    } // value < 1 保持默认 PAGINATION.DEFAULT_PAGE_SIZE
  }
  const rawCursor = readParam(query, 'cursor');
  const trimmedCursor = rawCursor?.trim();
  const result: CursorQuery = { limit };
  if (trimmedCursor && trimmedCursor.length > 0) {
    result.cursor = trimmedCursor;
  }
  return result;
}
