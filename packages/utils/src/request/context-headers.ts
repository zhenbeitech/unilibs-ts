/**
 * 请求上下文 Header 构建（通用机制）
 *
 * 不包含任何项目专用的 localStorage key 或 HTTP header 名。
 * 项目专用的上下文 header 应由应用层注入（通过 HttpAdapterOptions.hooks.beforeRequest）。
 */

export interface TenantContextSnapshot {
  tenantId: string | null;
  spaceId: string | null;
}

export function buildRequestHeaders(headers: Record<string, string> = {}, accessToken?: string | null): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    ...headers,
  };
}