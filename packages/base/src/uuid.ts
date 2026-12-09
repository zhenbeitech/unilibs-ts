import { randomUUID } from 'node:crypto';

/**
 * 对外资源标识统一 uuid v4（REST_API_STANDARD §二.3）
 *
 * 家族对位物：unilibs-go/base 的 NewUUID。薄封装 node:crypto.randomUUID，
 * 提供单点（未来若需要 uuid v7 等形态只改这里）。
 */
export function newUuid(): string {
  return randomUUID();
}
