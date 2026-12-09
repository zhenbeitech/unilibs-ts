/**
 * IAM 工厂门面（对位 unilibs-go/iam/iam.go 的 New）。
 *
 * 模式常量 + 配置 + 依赖袋 → IamService。local：本地引擎（内存默认存储，
 * 或宿主经 deps 自备）；uiam：外部认证权威（登录透传 + JWKS 验签 + 宿主
 * 影子目录，见 uiam/service.ts）。
 */

import { newIamError } from './api/errors.ts';
import type { Principal } from './api/types.ts';
import type { IdentityRecord } from './api/types.ts';
import type { IdentityStore } from './api/identity-store.ts';
import type { PermissionRegistry } from './api/registry.ts';
import type { IamService } from './api/service.ts';
import type { PermissionResolver, RoleAssignmentStore, SessionStore } from './local/stores.ts';
import type { MfaStore } from './local/mfa.ts';
import type { TenantSelectionStore } from './local/tenant.ts';
import type { PendingTokenStore } from './local/pending-token.ts';
import { LocalIamEngine } from './local/engine.ts';
import {
  MemoryIdentityStore,
  MemoryRoleAssignmentStore,
  MemorySessionStore,
} from './local/memory-stores.ts';
import { JwtIssuer, OpaqueIssuer } from './local/token.ts';
import type { LocalIamConfig } from './local/config.ts';
import { normalizeLocalIamConfig, TOKEN_MODE_JWT } from './local/config.ts';
import { UiamIamService } from './uiam/service.ts';
import type { UiamConfig } from './uiam/config.ts';
import { normalizeUiamConfig } from './uiam/config.ts';

/** 模式常量（空串按 local）。 */
export const MODE_LOCAL = 'local';
export const MODE_UIAM = 'uiam';

export interface IamConfig {
  /** '' / 'local' → 本地引擎；'uiam' → uiam 模式（须配 uiam.*）。 */
  mode?: string;
  local?: LocalIamConfig;
  /** uiam 模式配置（mode=uiam 时必填，缺 baseUrl 等非法形态工厂期 500）。 */
  uiam?: UiamConfig;
}

/** 依赖袋：全部可空——缺省时 local 模式落内存默认存储（本地开发/测试形态）。 */
export interface IamDeps {
  /** 身份主数据存储（缺省 MemoryIdentityStore，含登录节流能力）。 */
  identityStore?: IdentityStore;
  /** 会话存储（缺省 MemorySessionStore；仅 opaque 模式消费）。 */
  sessionStore?: SessionStore;
  /** 角色授权存储（缺省 MemoryRoleAssignmentStore）。 */
  roleStore?: RoleAssignmentStore;
  registry?: PermissionRegistry;
  resolver?: PermissionResolver;
  /**
   * 登录时宿主回填 Principal 上下文（tier/tenantCode/dataScope），冻结进会话
   * （0.4.6 透传给 LocalIamEngine；会话钉死企业上下文）。
   */
  sessionEnricher?: (principal: Principal, rec: IdentityRecord) => Principal | Promise<Principal>;
  /** MFA（TOTP）能力面（0.5.1 透传给 LocalIamEngine；未装配恒 501）。 */
  mfa?: MfaStore;
  /** 租户选择能力面（0.6.0 透传给 LocalIamEngine）：装配后 login 进租户门、selectTenant 激活；未装配恒 501。 */
  tenantSelectionStore?: TenantSelectionStore;
  /** 一次性 pending 票据存储（0.6.0；缺省 MemoryPendingTokenStore 内置）。 */
  pendingStore?: PendingTokenStore;
  /** 时钟注入（测试拨钟；缺省真实时钟）。 */
  now?: () => Date;
}

/**
 * 构造 IAM Service。local 模式：按 local.tokenMode 选 opaque（默认，可吊销）
 * 或 jwt（HS256，无吊销）签发器；非法配置（如 jwt 缺 secret）在此抛 500。
 */
export function createIam(cfg: IamConfig = {}, deps: IamDeps = {}): IamService {
  const mode = cfg.mode ?? MODE_LOCAL;
  if (mode !== MODE_LOCAL && mode !== '') {
    if (mode === MODE_UIAM) {
      // uiam：认证权威在远端身份服务，身份目录用宿主影子存储
      // （缺省内存仅本地开发形态，生产宿主应经 deps.identityStore 自备持久层）。
      return new UiamIamService(
        normalizeUiamConfig(cfg.uiam ?? { baseUrl: '' }),
        deps.identityStore ?? new MemoryIdentityStore(deps.now),
      );
    }
    throw newIamError(500, `iam: 未知模式 ${mode}`);
  }
  const local = cfg.local ?? {};
  const identities = deps.identityStore ?? new MemoryIdentityStore(deps.now);
  const roles = deps.roleStore ?? new MemoryRoleAssignmentStore();
  // 先归一（jwt 缺 secret 等非法配置在此抛出），签发器与引擎共用同一份定值，
  // 避免「引擎取默认 TTL、签发器拿 0」的装配漂移。
  const normalized = normalizeLocalIamConfig(local);
  const issuer =
    normalized.tokenMode === TOKEN_MODE_JWT
      ? new JwtIssuer(normalized.jwtSecret, normalized.tokenTtlMs)
      : new OpaqueIssuer(
          deps.sessionStore ?? new MemorySessionStore(deps.now),
          normalized.tokenTtlMs,
          normalized.tokenSliding,
        );
  return new LocalIamEngine(local, {
    identities,
    issuer,
    roles,
    registry: deps.registry,
    resolver: deps.resolver,
    sessionEnricher: deps.sessionEnricher,
    mfa: deps.mfa,
    tenantSelectionStore: deps.tenantSelectionStore,
    pendingStore: deps.pendingStore,
    now: deps.now,
  });
}
