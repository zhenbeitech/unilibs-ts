/**
 * uiam 模式配置与归一（对位 unilibs-go/iam/uiam/config.go）。
 *
 * 认证以远端身份服务为权威：登录透传、JWKS 本地验签；身份目录以宿主存储为
 * 读投影（影子目录）。时长一律毫秒数；默认值与 Go 侧逐项一致。
 */

import { newIamError } from '../api/errors.ts';

/** 默认值（对位 Go：权限缓存 5 分钟 / HTTP 超时 10s）。 */
export const DEFAULT_PERMISSIONS_CACHE_TTL_MS = 5 * 60 * 1000;
export const DEFAULT_TIMEOUT_MS = 10 * 1000;

export interface UiamConfig {
  /** 远端身份服务根地址（如 http://localhost:8081），必填（缺失归一期 500）。 */
  baseUrl?: string;
  /**
   * 本系统在远端身份服务中的租户编码（登录与 S2S 均携带 X-Tenant-Code；verify 用
   * tenant_code claim 做归属校验）。必填——留空即静默关闭归属校验，须显式走
   * insecureSkipTenantCheck 逃生门。
   */
  tenantCode?: string;
  /** S2S 服务应用（client_credentials），管理面建号/重置密码用；缺省则该能力面 501。 */
  clientId?: string;
  clientSecret?: string;
  /** 验签取钥的应用 id，缺省取 clientId。 */
  jwksAppId?: string;
  /** JWKS 地址，缺省 {baseUrl}/oauth2/jwks.json?appId={jwksAppId}。 */
  jwksUrl?: string;
  /** 权限码缓存时长（毫秒），默认 5 分钟。 */
  permissionsCacheTtlMs?: number;
  /** HTTP 超时（毫秒），默认 10s。 */
  timeoutMs?: number;
  /**
   * 显式声明「本部署不按 tenant_code 做归属校验」（单租户/无租户概念的远端
   * 部署逃生门），允许 tenantCode 留空。TenantCode 非空时本字段不改变运行时行为。
   */
  insecureSkipTenantCheck?: boolean;
  /** verify 时校验 aud claim（per-app keypair 部署建议配 clientId；缺省不校验）。 */
  audience?: string;
  /** verify 时校验 iss claim（缺省不校验）。 */
  issuer?: string;
  /**
   * verify 是否解析权限码（claims 优先，缺省查端点并 fail-closed）。宿主 guard
   * 路径若自管权限（本地缓存/角色映射），置 false 跳过——省一次上游调用并
   * 消除权限端点故障对验签路径的 403 放大。缺省 true（Go 对位语义）。
   */
  resolvePermissionsOnVerify?: boolean;
}

/** 归一后的 uiam 配置（全部字段带定值）。 */
export interface NormalizedUiamConfig {
  baseUrl: string;
  tenantCode: string;
  clientId: string;
  clientSecret: string;
  jwksAppId: string;
  jwksUrl: string;
  permissionsCacheTtlMs: number;
  timeoutMs: number;
  insecureSkipTenantCheck: boolean;
  audience: string;
  issuer: string;
  resolvePermissionsOnVerify: boolean;
}

/** 补齐默认值并校验必填项；非法配置抛 500（iam config: ...）。 */
export function normalizeUiamConfig(cfg: UiamConfig): NormalizedUiamConfig {
  if (!cfg.baseUrl) {
    throw newIamError(500, 'iam config: uiam.base_url 必填');
  }
  const tenantCode = cfg.tenantCode ?? '';
  const insecureSkipTenantCheck = cfg.insecureSkipTenantCheck ?? false;
  // 租户归属校验不可被静默关闭：要么配置 tenant_code，要么显式声明跳过。
  if (!tenantCode && !insecureSkipTenantCheck) {
    throw newIamError(
      500,
      'iam config: uiam.tenant_code 必填（或显式 insecureSkipTenantCheck=true 声明不做归属校验）',
    );
  }
  const clientId = cfg.clientId ?? '';
  const jwksAppId = cfg.jwksAppId || clientId;
  return {
    baseUrl: cfg.baseUrl ?? '',
    tenantCode,
    clientId,
    clientSecret: cfg.clientSecret ?? '',
    jwksAppId,
    jwksUrl: cfg.jwksUrl ?? `${cfg.baseUrl}/oauth2/jwks.json?appId=${jwksAppId}`,
    permissionsCacheTtlMs:
      cfg.permissionsCacheTtlMs && cfg.permissionsCacheTtlMs > 0
        ? cfg.permissionsCacheTtlMs
        : DEFAULT_PERMISSIONS_CACHE_TTL_MS,
    timeoutMs: cfg.timeoutMs && cfg.timeoutMs > 0 ? cfg.timeoutMs : DEFAULT_TIMEOUT_MS,
    insecureSkipTenantCheck,
    audience: cfg.audience ?? '',
    issuer: cfg.issuer ?? '',
    resolvePermissionsOnVerify: cfg.resolvePermissionsOnVerify ?? true,
  };
}
