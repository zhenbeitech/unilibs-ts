/**
 * Local IAM 引擎（对位 unilibs-go/iam/local/engine.go 的内核路径）。
 *
 * 所有状态经存储接口存取，令牌经 SessionIssuer 签发。权限码在登录时解析并
 * 冻结（opaque 会话行）或验签时现解析（jwt）。EIAM 扩展中租户门自 0.6.0 起
 * 装配（探测到 tenantSelectionStore 启用，selectTenant 同步激活）；组织/
 * 机器身份/多标识仍未装配——对应能力面恒 501，内核语义与 Go 侧零值路径
 * 逐字节对齐。
 */

import { newUuid } from '@zhenbei/unilibs-ts-base';

import {
  ERR_BAD_REQUEST,
  ERR_CONFLICT,
  ERR_FORBIDDEN,
  ERR_NOT_FOUND,
  ERR_NOT_IMPLEMENTED,
  ERR_TOO_MANY_REQUESTS,
  ERR_UNAUTHORIZED,
  IamError,
  IamPendingError,
  PENDING_MFA,
  PENDING_TENANT_SELECTION,
  TenantRef,
} from '../api/errors.ts';
import type { MfaStore } from './mfa.ts';
import { MemoryPendingTokenStore } from './pending-token.ts';
import type { PendingTokenStore } from './pending-token.ts';
import { SELECTION_TOKEN_TTL_MS } from './tenant.ts';
import type { TenantContext, TenantSelectionStore } from './tenant.ts';
import { verifyTotp } from './totp.ts';
import type { IdentityStore, IdentityUpdate } from '../api/identity-store.ts';
import type { PermissionRegistry } from '../api/registry.ts';
import type { IamService } from '../api/service.ts';
import type {
  ChangePasswordRequest,
  EnsureIdentityRequest,
  Identity,
  IdentityRecord,
  IamSession,
  LoginRequest,
  Principal,
  RegisterRequest,
  SelectTenantRequest,
  UpdateProfileRequest,
} from '../api/types.ts';
import { STATUS_NORMAL } from '../api/constants.ts';
import { hashPassword, verifyPassword } from './password.ts';
import type { LocalIamConfig, NormalizedLocalIamConfig } from './config.ts';
import { normalizeLocalIamConfig } from './config.ts';
import type {
  LoginThrottleStore,
  PermissionResolver,
  RoleAssignmentStore,
} from './stores.ts';
import type { SessionIssuer } from './token.ts';

export interface LocalIamEngineOptions {
  identities: IdentityStore;
  /** issuer 与 cfg.tokenMode 必须匹配（opaque ↔ OpaqueIssuer、jwt ↔ JwtIssuer），由工厂保证。 */
  issuer: SessionIssuer;
  /**
   * 登录时宿主回填 Principal 的 tier/tenantCode/dataScope，冻结进会话
   * （opaque 会话行 / JWT claims 同源生效）。「会话钉死企业上下文」
   * （IDENTITY_MODEL D8）——宿主多租户上下文随会话走，verify 原样还原。
   * 不传则维持内核语义（三字段空串）。仅 login 路径调用。
   */
  sessionEnricher?: (principal: Principal, rec: IdentityRecord) => Principal | Promise<Principal>;
  /** MFA（TOTP）能力面：装配且身份 enrolled 时 login 进 MFA 门（0.5.0）。 */
  mfa?: MfaStore;
  /** 租户选择能力面（0.6.0）：装配后 login 进租户门、selectTenant 激活；未装配恒 501。 */
  tenantSelectionStore?: TenantSelectionStore;
  /** 一次性 pending 票据存储（租户门 selectionToken 的载体；缺省 MemoryPendingTokenStore）。 */
  pendingStore?: PendingTokenStore;
  /** 未装配时 assignRoles/listRoleNames 恒 501（角色治理是软依赖，明确 501 而非静默空操作）。 */
  roles?: RoleAssignmentStore;
  registry?: PermissionRegistry;
  resolver?: PermissionResolver;
  /** 时钟注入（测试拨钟）。 */
  now?: () => Date;
}

export class LocalIamEngine implements IamService {
  private readonly cfg: NormalizedLocalIamConfig;
  private readonly identities: IdentityStore;
  private readonly sessionEnricher?: (principal: Principal, rec: IdentityRecord) => Principal | Promise<Principal>;
  private readonly mfa?: MfaStore;
  private readonly tenantSelectionStore: TenantSelectionStore | undefined;
  private readonly pendingStore: PendingTokenStore;
  private readonly issuer: SessionIssuer;
  private readonly roles: RoleAssignmentStore | undefined;
  private readonly registry: PermissionRegistry | undefined;
  private readonly resolver: PermissionResolver | undefined;
  // 登录节流：配置开启（>0）且身份存储实现 LoginThrottleStore 才挂上；
  // 未实现或显式关闭（<0）时保持 undefined，login 里的钩子全部 no-op。
  private readonly loginThrottle: LoginThrottleStore | undefined;
  private readonly now: () => Date;

  constructor(cfg: LocalIamConfig, opts: LocalIamEngineOptions) {
    this.mfa = opts.mfa;
    this.tenantSelectionStore = opts.tenantSelectionStore;
    this.pendingStore = opts.pendingStore ?? new MemoryPendingTokenStore(opts.now);
    this.cfg = normalizeLocalIamConfig(cfg);
    this.sessionEnricher = opts.sessionEnricher;
    this.identities = opts.identities;
    this.issuer = opts.issuer;
    this.roles = opts.roles;
    this.registry = opts.registry;
    this.resolver = opts.resolver;
    this.now = opts.now ?? (() => new Date());
    if (this.cfg.loginMaxFailures > 0 && isLoginThrottleStore(opts.identities)) {
      this.loginThrottle = opts.identities;
    }
  }

  /** 生效的令牌模式（opaque/jwt），供工厂与测试断言。 */
  tokenMode(): string {
    return this.cfg.tokenMode;
  }

  async register(req: RegisterRequest): Promise<Identity> {
    if (
      req.identifier === '' ||
      req.password.length < this.cfg.passwordMinLen ||
      req.password.length > this.cfg.passwordMaxLen
    ) {
      throw ERR_BAD_REQUEST;
    }
    const passwordHash = await hashPassword(req.password, this.cfg.bcryptCost);
    const rec: IdentityRecord = {
      id: newUuid(),
      identifier: req.identifier,
      displayName: req.displayName ?? '',
      email: req.email ?? '',
      phone: req.phone ?? '',
      avatar: req.avatar ?? '',
      status: STATUS_NORMAL,
      attributes: req.attributes ? { ...req.attributes } : undefined,
      passwordHash,
    };
    await this.identities.create(rec);
    return stripHash(rec);
  }

  async count(): Promise<number> {
    return this.identities.count();
  }

  async login(req: LoginRequest): Promise<IamSession> {
    if (req.identifier === '') {
      throw ERR_BAD_REQUEST;
    }
    const rec = await this.verifyCredentials(req.identifier, req.password);
    // MFA 门（0.5.0）：已 enrolled 身份登录进中间态，凭一次性票据二次验证后签发。
    if (this.mfa && (await this.mfa.isEnrolled(rec.id))) {
      const mfaToken = await this.mfa.issueMfaTicket(rec.id, 5 * 60_000);
      throw new IamPendingError({ code: 401, kind: PENDING_MFA, mfaToken });
    }
    // 租户门（0.6.0）：MFA 之后、签发之前——0/1/n 三态（未装配租户扩展时全量放行）。
    return await this.issueLoginSession(rec);
  }

  async verify(token: string): Promise<Principal> {
    const p = await this.issuer.resolve(token, this.now());
    let rec: IdentityRecord;
    try {
      rec = await this.identities.get(p.id);
    } catch {
      // 令牌有效但身份已删：视同未认证（opaque 会话在身份删除后应失效）。
      throw ERR_UNAUTHORIZED;
    }
    if (rec.status !== STATUS_NORMAL) {
      throw ERR_FORBIDDEN;
    }
    const principal: Principal = {
      ...stripHash(rec),
      sessionId: p.sessionId,
      tier: p.tier,
      tenantCode: p.tenantCode,
      dataScope: p.dataScope,
      principalType: p.principalType,
      // jwt 模式令牌不带权限码，验签时现解析；opaque 已冻结在会话里。
      permissionCodes: p.permissionCodes ?? (await this.resolvePermissions(rec)),
    };
    return principal;
  }

  async logout(token: string): Promise<void> {
    await this.issuer.revoke(token);
  }

  /**
   * 会话续期（0.6.0 契约面，「验签即续期，返还同 token」语义）：verify
   * 全量校验即「会话存在」判定——未知/过期/身份已删 401、非活跃 403。滑动
   * opaque 签发器在 resolve 内完成 touch（会话行过期时刻已重置为 now+TTL），
   * 本方法按同一窗口回填重建 session 的 expiresAt、token 原样返回。无 toucher
   * 能力（jwt / 非 sliding 配置）时不续期，仅确认未过期并返回会话——真实失效
   * 点仍由会话行 / JWT exp 执法，本值只是当前 TTL 窗口的呈现。
   */
  async refresh(token: string): Promise<IamSession> {
    const principal = await this.verify(token);
    return {
      token,
      expiresAt: new Date(this.now().getTime() + this.cfg.tokenTtlMs).toISOString(),
      principal,
    };
  }

  async get(identityId: string): Promise<Identity> {
    return stripHash(await this.identities.get(identityId));
  }

  async getByIdentifier(identifier: string): Promise<Identity> {
    return stripHash(await this.identities.getByIdentifier(identifier));
  }

  async listByIds(identityIds: string[]): Promise<Identity[]> {
    const recs = await this.identities.listByIds(identityIds);
    return recs.map(stripHash);
  }

  async updateProfile(identityId: string, req: UpdateProfileRequest): Promise<Identity> {
    const fields: IdentityUpdate = {};
    if (req.displayName !== undefined) fields.displayName = req.displayName;
    if (req.email !== undefined) fields.email = req.email;
    if (req.phone !== undefined) fields.phone = req.phone;
    if (req.avatar !== undefined) fields.avatar = req.avatar;
    if (req.attributes !== undefined) {
      // Attributes 浅合并：先取既有扩展袋，再覆盖请求携带的键。
      const rec = await this.identities.get(identityId);
      fields.attributes = { ...rec.attributes, ...req.attributes };
    }
    if (Object.keys(fields).length === 0) {
      return this.get(identityId);
    }
    await this.identities.update(identityId, fields);
    return this.get(identityId);
  }

  async changePassword(identityId: string, req: ChangePasswordRequest): Promise<void> {
    if (req.newPassword.length < this.cfg.passwordMinLen || req.newPassword.length > this.cfg.passwordMaxLen) {
      throw ERR_BAD_REQUEST;
    }
    const rec = await this.identities.get(identityId);
    if (!(await verifyPassword(req.oldPassword, rec.passwordHash))) {
      throw ERR_UNAUTHORIZED;
    }
    await this.updatePasswordHash(identityId, req.newPassword);
  }

  async resetPassword(identityId: string, newPassword: string): Promise<void> {
    if (newPassword.length < this.cfg.passwordMinLen || newPassword.length > this.cfg.passwordMaxLen) {
      throw ERR_BAD_REQUEST;
    }
    await this.updatePasswordHash(identityId, newPassword);
  }

  async assignRoles(identityId: string, roleNames: string[]): Promise<void> {
    if (!this.roles) throw ERR_NOT_IMPLEMENTED;
    await this.roles.setRoleNames(identityId, roleNames);
  }

  async listRoleNames(identityId: string): Promise<string[]> {
    if (!this.roles) throw ERR_NOT_IMPLEMENTED;
    return this.roles.listRoleNames(identityId);
  }

  async verifyMfa(mfaToken: string, code: string): Promise<IamSession> {
    if (!mfaToken || !code) {
      throw ERR_BAD_REQUEST;
    }
    if (!this.mfa) {
      // 未装配 MFA 能力面（能力探测 supported()=false）→ 501
      throw ERR_NOT_IMPLEMENTED;
    }
    const identityId = await this.mfa.consumeMfaTicket(mfaToken);
    if (!identityId) {
      // 票据无效/过期/重放（一次性语义）
      throw ERR_UNAUTHORIZED;
    }
    const secret = await this.mfa.getTotpSecret(identityId);
    if (!secret || !verifyTotp(secret, code, this.now().getTime())) {
      throw ERR_UNAUTHORIZED;
    }
    const rec = await this.identities.get(identityId);
    if (rec.status !== STATUS_NORMAL) {
      throw ERR_FORBIDDEN;
    }
    // MFA 通过后仍可能进下一中间态：租户门与 login 同口径（对位 uiam「MFA 后选租户」）。
    return await this.issueLoginSession(rec);
  }

  /**
   * 多租户选择登录（0.6.0 local 分支，契约两路径二选一）：免密 = selectionToken
   * 一次性票据（login 租户门签发）；重认证 = identifier+password（
   * switch-tenant 语义，凭证校验与 login 同口径）。归属经 resolveMembershipContext
   * fail-closed 校验后冻结所选租户签发会话（sessionEnricher 照常作用，tenantCode
   * 以门裁定为准）。未装配租户扩展恒 501。
   */
  async selectTenant(req: SelectTenantRequest): Promise<IamSession> {
    if (!this.tenantSelectionStore) {
      // 未装配租户扩展 → 501（能力面显式缺席，不静默降级）。
      throw ERR_NOT_IMPLEMENTED;
    }
    if (!req.tenantCode) {
      // 归属校验必须有目标租户（对位 uiam 分支同形 400）。
      throw ERR_BAD_REQUEST;
    }
    let rec: IdentityRecord;
    if (req.selectionToken) {
      const payload = await this.pendingStore.take(req.selectionToken);
      // 一次性语义：未知/过期/重放/异种载荷一律 401。
      if (!payload || payload.kind !== 'tenant-selection') {
        throw ERR_UNAUTHORIZED;
      }
      rec = await this.loadLoginableIdentity(payload.identityId);
    } else {
      if (!req.identifier || !req.password) {
        // 免密与重认证皆缺 → 400（对位 uiam 分支同形）。
        throw ERR_BAD_REQUEST;
      }
      rec = await this.verifyCredentials(req.identifier, req.password);
    }
    let ctx: TenantContext;
    try {
      ctx = await this.tenantSelectionStore.resolveMembershipContext(rec.id, req.tenantCode);
    } catch (err) {
      // 未命中/停用 → 404（fail-closed）；自备存储的「不存在」类错误在此归一。
      if (isNotFoundLike(err)) throw ERR_NOT_FOUND;
      throw err;
    }
    return this.freezeTenantCode(rec, ctx.tenantCode);
  }

  /**
   * 无密码签发会话（信任缝）：宿主已自验外部凭证后服务端内部调用。
   * 与 login 的差别只在凭证来源；未命中 404（内部缝无需防枚举）。
   */
  async exchangeSession(identifier: string): Promise<IamSession> {
    if (identifier === '') {
      throw ERR_BAD_REQUEST;
    }
    let rec: IdentityRecord;
    try {
      rec = await this.identities.getByIdentifier(identifier);
    } catch (err) {
      // 未命中按 404 口径（内部信任缝无需防枚举），其余存储错误透传。
      if (isNotFoundLike(err)) throw ERR_NOT_FOUND;
      throw err;
    }
    if (rec.status !== STATUS_NORMAL) {
      throw ERR_FORBIDDEN;
    }
    return this.issueSession(rec);
  }

  /**
   * 外部身份静默建档（get-or-create 信任缝）：命中 → 仅回填空缺；未命中 →
   * 以空口令摘要创建（不经 register 的口令强校验；login 因 bcrypt 对空摘要
   * 必败恒 401，该身份只能经本信任缝或既有会话进入）；并发建档撞唯一键 →
   * 重取一次转回填路径。
   */
  async ensureIdentity(req: EnsureIdentityRequest): Promise<Identity> {
    if (!req || req.identifier === '') {
      throw ERR_BAD_REQUEST;
    }
    let rec: IdentityRecord | undefined;
    try {
      rec = await this.identities.getByIdentifier(req.identifier);
    } catch (err) {
      // 非「不存在」类错误透传（自备存储可能抛同码新实例而非哨兵）。
      if (!isNotFoundLike(err)) throw err;
    }
    if (rec) {
      return this.backfillIdentity(rec, req);
    }
    const created: IdentityRecord = {
      id: newUuid(),
      identifier: req.identifier,
      displayName: req.displayName ?? '',
      email: '',
      phone: '',
      avatar: req.avatar ?? '',
      status: STATUS_NORMAL,
      attributes: req.attributes ? { ...req.attributes } : undefined,
      passwordHash: '',
    };
    try {
      await this.identities.create(created);
    } catch (err) {
      if (!isConflictLike(err)) throw err;
      // 并发建档撞唯一键：重取一次转回填路径。
      const again = await this.identities.getByIdentifier(req.identifier);
      return this.backfillIdentity(again, req);
    }
    return stripHash(created);
  }

  /** 只回填空缺：display_name/avatar 既有值为空且请求值非空才进更新；attributes 键级合并只补缺失键。 */
  private async backfillIdentity(
    rec: IdentityRecord,
    req: EnsureIdentityRequest,
  ): Promise<Identity> {
    const fields: IdentityUpdate = {};
    if (req.displayName && rec.displayName === '') {
      fields.displayName = req.displayName;
    }
    if (req.avatar && rec.avatar === '') {
      fields.avatar = req.avatar;
    }
    if (req.attributes && Object.keys(req.attributes).length > 0) {
      const merged: Record<string, unknown> = { ...rec.attributes };
      let added = false;
      for (const [k, v] of Object.entries(req.attributes)) {
        if (!(k in merged)) {
          merged[k] = v;
          added = true;
        }
      }
      if (added) fields.attributes = merged;
    }
    if (Object.keys(fields).length > 0) {
      await this.identities.update(rec.id, fields);
      return this.get(rec.id);
    }
    return stripHash(rec);
  }

  /**
   * 凭证校验共享段（login / selectTenant 重认证路径同口径）：节流 → 防枚举 →
   * 口令 → 状态 → 成功清零。未命中不记失败（防撒网式撞库用随机标识灌计数表）。
   */
  private async verifyCredentials(identifier: string, password: string): Promise<IdentityRecord> {
    if (await this.lockedOut(identifier)) {
      throw ERR_TOO_MANY_REQUESTS;
    }
    let rec: IdentityRecord;
    try {
      rec = await this.identities.getByIdentifier(identifier);
    } catch {
      // 不泄露账号是否存在：未命中与密码错误同为 401。
      throw ERR_UNAUTHORIZED;
    }
    if (!(await verifyPassword(password, rec.passwordHash))) {
      await this.recordLoginFailure(identifier);
      throw ERR_UNAUTHORIZED;
    }
    if (rec.status !== STATUS_NORMAL) {
      throw ERR_FORBIDDEN;
    }
    await this.clearLoginFailures(identifier);
    return rec;
  }

  /** 票据路径的门后身份装载：已删 → 401（视同未认证，同 verify 口径）；非活跃 → 403。 */
  private async loadLoginableIdentity(identityId: string): Promise<IdentityRecord> {
    let rec: IdentityRecord;
    try {
      rec = await this.identities.get(identityId);
    } catch (err) {
      if (isNotFoundLike(err)) throw ERR_UNAUTHORIZED;
      throw err;
    }
    if (rec.status !== STATUS_NORMAL) {
      throw ERR_FORBIDDEN;
    }
    return rec;
  }

  /**
   * login 类会话签发（login / verifyMfa 共用）：先过租户门再冻结签发。
   * 未装配租户扩展 → 维持既有语义（enricher 全权决定上下文）。装配后：
   * 0 租户 → tenantCode=''（平台管理员）；1 租户 → 直接冻结；>1 →
   * PENDING_TENANT_SELECTION（selectionToken + availableTenants，409）。
   */
  private async issueLoginSession(rec: IdentityRecord): Promise<IamSession> {
    if (!this.tenantSelectionStore) {
      return this.issueSession(rec, this.sessionEnricher);
    }
    const contexts = await this.tenantSelectionStore.listTenantCodesFor(rec.id);
    if (contexts.length > 1) {
      const selectionToken = await this.pendingStore.put(
        { kind: 'tenant-selection', identityId: rec.id },
        SELECTION_TOKEN_TTL_MS,
      );
      throw new IamPendingError({
        code: 409,
        kind: PENDING_TENANT_SELECTION,
        selectionToken,
        availableTenants: contexts.map(tenantRefOf),
      });
    }
    return this.freezeTenantCode(rec, contexts.length === 1 ? contexts[0].tenantCode : '');
  }

  /** 租户门冻结包装：sessionEnricher 照常作用（tier/dataScope 等），tenantCode 以门裁定为准。 */
  private async freezeTenantCode(rec: IdentityRecord, tenantCode: string): Promise<IamSession> {
    const enrich = async (principal: Principal, r: IdentityRecord): Promise<Principal> => {
      const base = this.sessionEnricher ? await this.sessionEnricher(principal, r) : principal;
      return { ...base, tenantCode };
    };
    return this.issueSession(rec, enrich);
  }

  /** 冻结签发核心：解析权限码进 principal 后经 issuer 签发；enricher 回填宿主上下文。 */
  private async issueSession(
    rec: IdentityRecord,
    enricher?: (principal: Principal, rec: IdentityRecord) => Principal | Promise<Principal>,
  ): Promise<IamSession> {
    const codes = await this.resolvePermissions(rec);
    let principal: Principal = {
      ...stripHash(rec),
      sessionId: '',
      permissionCodes: codes,
      tier: '',
      tenantCode: '',
      dataScope: '',
      principalType: '',
    };
    if (enricher) {
      principal = await enricher(principal, rec);
    }
    const { token, expiresAt } = await this.issuer.issue(principal, this.now());
    return { token, expiresAt: expiresAt.toISOString(), principal };
  }

  /** 角色授权表（经注册表静态映射展开）∪ 宿主 resolver，去重排序；两者皆缺 → 空集。 */
  private async resolvePermissions(rec: IdentityRecord): Promise<string[]> {
    if (!this.roles && !this.resolver) return [];
    let roleNames: string[] = [];
    if (this.roles) {
      try {
        roleNames = await this.roles.listRoleNames(rec.id);
      } catch {
        return [];
      }
    }
    let codes: string[] = [];
    if (this.registry) {
      codes = this.registry.codesOf(roleNames);
    }
    if (this.resolver) {
      let extra: string[];
      try {
        extra = await this.resolver(rec);
      } catch {
        return [];
      }
      codes = [...codes, ...extra];
    }
    return dedupeStrings(codes);
  }

  /** 窗口内有效失败计数达上限即锁定（正确密码也 429）；计数查询失败放行——节流是防护手段，可用性优先。 */
  private async lockedOut(identifier: string): Promise<boolean> {
    if (!this.loginThrottle) return false;
    try {
      const n = await this.loginThrottle.countLoginFailures(
        identifier,
        this.now(),
        this.cfg.loginFailWindowMs,
      );
      return n >= this.cfg.loginMaxFailures;
    } catch {
      return false;
    }
  }

  /** 密码比对失败后计数（尽力而为，落库失败静默忽略）。 */
  private async recordLoginFailure(identifier: string): Promise<void> {
    if (!this.loginThrottle) return;
    try {
      await this.loginThrottle.recordLoginFailure(
        identifier,
        this.now(),
        this.cfg.loginFailWindowMs,
      );
    } catch {
      // ignore
    }
  }

  /** 登录成功后清零（尽力而为，落库失败静默忽略）。 */
  private async clearLoginFailures(identifier: string): Promise<void> {
    if (!this.loginThrottle) return;
    try {
      await this.loginThrottle.clearLoginFailures(identifier);
    } catch {
      // ignore
    }
  }

  private async updatePasswordHash(identityId: string, newPassword: string): Promise<void> {
    const passwordHash = await hashPassword(newPassword, this.cfg.bcryptCost);
    await this.identities.update(identityId, { passwordHash });
  }
}

function stripHash(rec: IdentityRecord): Identity {
  const { passwordHash: _passwordHash, ...identity } = rec;
  return identity;
}

/** TenantContext → wire 候选（availableTenants 条目 {id,code,name,logo}）：id 用 tenantCode、name 用 tenantName。 */
function tenantRefOf(ctx: TenantContext): TenantRef {
  return { id: ctx.tenantCode, code: ctx.tenantCode, name: ctx.tenantName ?? '', logo: '' };
}

function dedupeStrings(input: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of input) {
    if (s !== '' && !seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  }
  out.sort();
  return out;
}

/** 身份存储的 LoginThrottleStore 能力探测（可选实现）。 */
function isLoginThrottleStore(store: IdentityStore): store is IdentityStore & LoginThrottleStore {
  return (
    typeof (store as Partial<LoginThrottleStore>).countLoginFailures === 'function' &&
    typeof (store as Partial<LoginThrottleStore>).recordLoginFailure === 'function' &&
    typeof (store as Partial<LoginThrottleStore>).clearLoginFailures === 'function'
  );
}

/** 「不存在」类错误判定：哨兵身份比对 + 同码 IamError 兜底（自备存储可抛新实例）。 */
function isNotFoundLike(err: unknown): boolean {
  return err === ERR_NOT_FOUND || (err instanceof IamError && err.code === 404);
}

function isConflictLike(err: unknown): boolean {
  return err === ERR_CONFLICT || (err instanceof IamError && err.code === 409);
}
