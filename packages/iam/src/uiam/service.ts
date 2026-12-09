/**
 * UiamIamService——uiam 模式的 IamService 实现（对位 unilibs-go/iam/uiam/service.go）。
 *
 * 职责切分：
 * - 凭证/认证：远端身份服务权威——登录透传（远端 JWT 即会话令牌）、JWKS 本地验签、
 *   密码变更代理到远端；
 * - 身份目录/资料：宿主存储为读投影（影子目录）。影子行在登录/验签时按需补建，
 *   缺失永不阻断认证（failure never blocks login）。
 *
 * 影子行的 attributes.uiam_user_id / uiam_membership_id 记录远端 membership
 * uuid（0.6.0 起双键同源回填，后者供宿主 provisioning 回填租户 membership）。
 * 未装配能力（exchangeSession/assignRoles/listRoleNames）恒 501：凭证/角色治理
 * 的权威在远端侧。
 */

import crypto from 'node:crypto';

import {
  ERR_BAD_REQUEST,
  ERR_CONFLICT,
  ERR_FORBIDDEN,
  ERR_NOT_FOUND,
  ERR_NOT_IMPLEMENTED,
  IamPendingError,
  PENDING_MFA,
  PENDING_SPACE_SELECTION,
  PENDING_TENANT_SELECTION,
  isIamError,
  newIamError,
  type TenantRef,
} from '../api/errors.ts';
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
import type { IdentityStore, IdentityUpdate } from '../api/identity-store.ts';
import type { IamService } from '../api/service.ts';
import { PRINCIPAL_TYPE_MACHINE, STATUS_NORMAL, TIER_ENTERPRISE, TIER_PLATFORM, TIER_WORKSPACE } from '../api/constants.ts';
import type { NormalizedUiamConfig } from './config.ts';
import { UiamClient, type LoginResult, type UserInfo } from './client.ts';
import { S2STokenManager, UiamHttp } from './http.ts';
import { UiamJwtVerifier } from './jwks.ts';

export interface UiamServiceOptions {
  /** 端点投影（测试可注入间谍）。 */
  client?: UiamClient;
  /** JWKS 验签器（测试可注入）。 */
  verifier?: UiamJwtVerifier;
  now?: () => Date;
  /** 远端侧告警出口（典型：建号推送失败——本地投影已写，待补推自愈）。 */
  log?: (msg: string) => void;
}

const FALLBACK_SESSION_MS = 60 * 60 * 1000;

/** /oauth2/token refresh_token grant 的标准 OAuth2 token 响应（wire snake_case）。 */
interface RefreshTokenWire {
  access_token?: string;
  refresh_token?: string | null;
  expires_in?: number;
}

function claimString(claims: Record<string, unknown>, key: string): string {
  const v = claims[key];
  return typeof v === 'string' ? v : '';
}

/** permissions claim 支持 string[] 与 {code}[] 两种形态；非数组返回 null（未携带）。 */
function codesFromClaim(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) {
    return null;
  }
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      out.push(item);
    } else if (typeof item === 'object' && item !== null) {
      const code = (item as { code?: unknown }).code;
      if (typeof code === 'string' && code) {
        out.push(code);
      }
    }
  }
  return out;
}

/** 用户令牌 tier 映射：远端单租户绑定，用户会话即企业上下文（缺失宽松缺省 enterprise）。 */
function tierOfClaims(claims: Record<string, unknown>): string {
  switch (claimString(claims, 'tier')) {
    case 'system':
      return TIER_PLATFORM;
    case 'workspace':
      return claimString(claims, 'space_code') ? TIER_WORKSPACE : TIER_ENTERPRISE;
    default:
      return TIER_ENTERPRISE;
  }
}

/** 机器令牌 tier 映射：缺失/不认识 → 空串 fail-closed（与 local 端对偶）。 */
function tierOfMachineClaims(claims: Record<string, unknown>): string {
  switch (claimString(claims, 'tier')) {
    case 'system':
      return TIER_PLATFORM;
    case 'workspace':
      return claimString(claims, 'space_code') ? TIER_WORKSPACE : '';
    case 'tenant':
      return TIER_ENTERPRISE;
    default:
      return '';
  }
}

/** M2M 令牌一票判别：principal_type claim 透传（machine|agent）；缺失回退「有 client_id 且无 user_id 即机器」。 */
function principalTypeOfClaims(claims: Record<string, unknown>): string {
  const pt = claimString(claims, 'principal_type');
  if (pt === PRINCIPAL_TYPE_MACHINE || pt === 'agent') {
    return pt;
  }
  if (claimString(claims, 'client_id') && !claimString(claims, 'user_id')) {
    return PRINCIPAL_TYPE_MACHINE;
  }
  return '';
}

function isCode(err: unknown, code: number): boolean {
  return isIamError(err) && err.code === code;
}

function stripHash(rec: IdentityRecord): Identity {
  const { passwordHash: _hash, ...identity } = rec;
  void _hash;
  return identity;
}

export class UiamIamService implements IamService {
  private readonly norm: NormalizedUiamConfig;
  private readonly dir: IdentityStore;
  private clientOpt?: UiamClient;
  private httpOpt?: UiamHttp;
  private verifierOpt?: UiamJwtVerifier;
  private readonly now: () => Date;
  private readonly log: (msg: string) => void;
  private readonly permCache = new Map<string, { codes: string[]; expiresAtMs: number }>();

  constructor(norm: NormalizedUiamConfig, dir: IdentityStore, opts: UiamServiceOptions = {}) {
    this.norm = norm;
    this.dir = dir;
    // client/verifier 惰性构建：注入间谍 client 的测试（或不触网的管理面用例）
    // 不该因为 norm 不完整而炸默认 JWKS 的 URL 解析。
    this.clientOpt = opts.client;
    this.verifierOpt = opts.verifier;
    this.now = opts.now ?? (() => new Date());
    this.log = opts.log ?? ((msg) => console.warn(msg));
  }

  /** HTTP 底座（client 与 refresh 共用同一实例，wire 行为单源）。 */
  private get http(): UiamHttp {
    this.httpOpt ??= new UiamHttp(this.norm);
    return this.httpOpt;
  }

  private get client(): UiamClient {
    this.clientOpt ??= (() => {
      const http = this.http;
      return new UiamClient(this.norm, http, new S2STokenManager(http));
    })();
    return this.clientOpt;
  }

  private get verifier(): UiamJwtVerifier {
    this.verifierOpt ??= new UiamJwtVerifier(this.norm.jwksUrl, {
      audience: this.norm.audience || undefined,
      issuer: this.norm.issuer || undefined,
    });
    return this.verifierOpt;
  }

  async register(req: RegisterRequest): Promise<Identity> {
    if (!req.identifier || !req.password) {
      throw ERR_BAD_REQUEST;
    }
    const rec: IdentityRecord = {
      id: crypto.randomUUID(),
      identifier: req.identifier,
      displayName: req.displayName ?? '',
      email: req.email ?? '',
      phone: req.phone ?? '',
      avatar: req.avatar ?? '',
      status: STATUS_NORMAL,
      attributes: { ...(req.attributes ?? {}) },
      passwordHash: '',
    };
    try {
      await this.dir.create(rec);
    } catch (err) {
      if (!isCode(err, 409)) {
        throw err;
      }
      // 本地唯一键冲突：既有行未关联远端（历史推送悬挂）→ 以既有 uuid 作
      // external_id 重推收敛并返回既有身份；已关联 → 真·重名注册 409。
      const existing = await this.dir.getByIdentifier(req.identifier);
      if (typeof existing.attributes?.uiam_user_id === 'string' && existing.attributes.uiam_user_id) {
        throw newIamError(409, 'iam: identifier 已注册');
      }
      await this.pushNewUser(existing, req);
      return stripHash(existing);
    }
    await this.pushNewUser(rec, req);
    return stripHash(rec);
  }

  /** 推送建号到远端：失败仅告警绝不向上抛——本地投影已写，下次同步/补推自愈。 */
  private async pushNewUser(rec: IdentityRecord, req: RegisterRequest): Promise<void> {
    let membershipId: string;
    try {
      membershipId = await this.client.batchImportUser({
        username: req.identifier,
        externalId: rec.id,
        displayName: req.displayName ?? '',
        email: req.email ?? '',
        phone: req.phone ?? '',
        password: req.password,
      });
    } catch (err) {
      this.log(`[uiam] identity 推送失败(本地投影已写,下次同步/补推自愈): identifier=${req.identifier} external_id=${rec.id} 原因=${String(err)}`);
      return;
    }
    if (!membershipId) {
      return;
    }
    const merged = { ...(rec.attributes ?? {}), uiam_user_id: membershipId };
    rec.attributes = merged;
    try {
      await this.dir.update(rec.id, { attributes: merged });
    } catch (err) {
      this.log(`[uiam] uiam_user_id 回填失败(待补推自愈): identity=${rec.id} membership=${membershipId} 原因=${String(err)}`);
    }
  }

  async count(): Promise<number> {
    return this.dir.count();
  }

  async login(req: LoginRequest): Promise<IamSession> {
    if (!req.identifier) {
      throw ERR_BAD_REQUEST;
    }
    const res = await this.client.login(req.identifier, req.password);
    this.throwIfPending(res);
    return this.sessionFromLoginResult(res, req.identifier);
  }

  async verify(token: string): Promise<Principal> {
    const claims = await this.verifier.verify(token);
    // 租户归属校验：配置了 tenantCode 时 claim 缺失按归属不明处理（与不符同样拒绝）。
    if (this.norm.tenantCode && claimString(claims, 'tenant_code') !== this.norm.tenantCode) {
      throw ERR_FORBIDDEN;
    }
    const pt = principalTypeOfClaims(claims);
    if (pt === PRINCIPAL_TYPE_MACHINE || pt === 'agent') {
      return this.verifyMachineClaims(claims, pt);
    }
    // sub（平台用户名）是影子行 identifier 的同域值，优先定位；phone 仅兜底
    // （0.4.4：与 LoginResp user.username 对齐，避免按手机号补建出第二行）。
    const identifier = claimString(claims, 'sub') || claimString(claims, 'phone');
    if (!identifier) {
      throw newIamError(401, 'uiam: 令牌缺少身份标识（sub/phone）');
    }
    let rec: IdentityRecord;
    try {
      rec = await this.dir.getByIdentifier(identifier);
    } catch (err) {
      if (!isCode(err, 404)) {
        throw err;
      }
      // membership_uuid 优先（远端 JWT 补发 UUIDv7 域，与登录响应 user.user_id 同域）；
      // 无 membership_uuid 时回退 membership_id / user_id（兼容旧部署与单测）。
      rec = await this.createShadow(
        {
          userId:
            claimString(claims, 'membership_uuid') ||
            claimString(claims, 'membership_id') ||
            claimString(claims, 'user_id'),
          username: claimString(claims, 'sub'),
          nickname: '',
          email: claimString(claims, 'email'),
          phone: claimString(claims, 'phone'),
          avatar: '',
          tenantCode: claimString(claims, 'tenant_code'),
          spaceId: '',
        },
        identifier,
      );
    }
    if (rec.status !== STATUS_NORMAL) {
      // 本地投影的停用是强制下线的执法点。
      throw ERR_FORBIDDEN;
    }
    // guard 模式（resolvePermissionsOnVerify=false）：宿主自管权限时跳过解析，
    // 消除权限端点故障对验签路径的 403 放大（0.4.4）。
    const codes = this.norm.resolvePermissionsOnVerify
      ? await this.resolvePermissions(token, claims)
      : [];
    // 平台租户 uuid 瞬态透传（0.4.3，不落影子存储）：宿主按 uuid 解析租户行用。
    const verifyAttrs = { ...(rec.attributes ?? {}) };
    const tenantIdClaim = claimString(claims, 'tenant_id');
    if (tenantIdClaim) {
      verifyAttrs.uiam_tenant_id = tenantIdClaim;
    }
    return {
      ...stripHash(rec),
      attributes: verifyAttrs,
      sessionId: claimString(claims, 'jti'),
      permissionCodes: codes,
      tier: tierOfClaims(claims),
      tenantCode: claimString(claims, 'tenant_code'),
      dataScope: '',
      principalType: '',
    };
  }

  private verifyMachineClaims(claims: Record<string, unknown>, pt: string): Principal {
    const clientId = claimString(claims, 'client_id') || claimString(claims, 'sub');
    if (!clientId) {
      throw newIamError(401, 'uiam: 机器令牌缺少身份标识（client_id/sub）');
    }
    const codes = codesFromClaim(claims['permissions']) ?? [];
    return {
      id: clientId,
      identifier: clientId,
      displayName: '',
      email: '',
      phone: '',
      avatar: '',
      status: STATUS_NORMAL,
      sessionId: claimString(claims, 'jti'),
      permissionCodes: codes,
      tier: tierOfMachineClaims(claims),
      tenantCode: claimString(claims, 'tenant_code'),
      dataScope: '',
      principalType: pt,
    };
  }

  /** 权限码：JWT permissions claim 优先；缺省查远端权限端点（按 token 摘要缓存），失败 fail-closed。 */
  private async resolvePermissions(token: string, claims: Record<string, unknown>): Promise<string[]> {
    const fromClaim = codesFromClaim(claims['permissions']);
    if (fromClaim !== null) {
      return fromClaim;
    }
    const key = crypto.createHash('sha256').update(token).digest('hex');
    const cached = this.permCache.get(key);
    if (cached && this.now().getTime() < cached.expiresAtMs) {
      return cached.codes;
    }
    let codes: string[];
    try {
      codes = await this.client.permissions(token);
    } catch {
      throw newIamError(403, 'uiam: 权限解析失败，已拒绝（fail-closed）');
    }
    this.permCache.set(key, {
      codes,
      expiresAtMs: this.now().getTime() + this.norm.permissionsCacheTtlMs,
    });
    return codes;
  }

  async logout(token: string): Promise<void> {
    try {
      await this.client.logout(token);
    } catch (err) {
      // 幂等：令牌在远端侧已失效视同登出成功。
      if (isCode(err, 401)) {
        return;
      }
      throw err;
    }
  }

  /**
   * 会话续期（0.6.0 契约面）：POST
   * {baseUrl}/oidc/token refresh_token grant（标准 OAuth2 token 端点，
   * 与 S2STokenManager 同路径）——表单 client_id/
   * client_secret/refresh_token，X-Tenant-Code 头由 UiamHttp 底座默认携带。标准 OAuth2 token
   * 响应：expires_in（秒）→ expiresAt 映射、refresh_token 透传（平台轮换/复用
   * 语义由服务端侧决定）；principal 对新令牌走 verify 全量管线重建（租户归属
   * 校验/影子补建/权限解析同口径）。无效/过期 refresh token 上游 401 透传
   * （引导重登）；未配置 client 凭证 → 501（能力未装配，不静默降级）。
   */
  async refresh(token: string): Promise<IamSession> {
    if (!this.norm.clientId || !this.norm.clientSecret) {
      throw newIamError(501, 'uiam: 未配置 S2S 凭证（clientId/clientSecret），refresh 能力不可用');
    }
    const wire = (await this.http.request('POST', '/oidc/token', {
      form: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: this.norm.clientId,
        client_secret: this.norm.clientSecret,
        refresh_token: token,
      }),
    })) as RefreshTokenWire;
    if (!wire.access_token) {
      throw newIamError(502, 'uiam: refresh 响应缺少 access_token');
    }
    const principal = await this.verify(wire.access_token);
    const ttlMs = (wire.expires_in ?? 0) > 0 ? wire.expires_in! * 1000 : FALLBACK_SESSION_MS;
    const session: IamSession = {
      token: wire.access_token,
      expiresAt: new Date(this.now().getTime() + ttlMs).toISOString(),
      principal,
    };
    if (wire.refresh_token) {
      session.refreshToken = wire.refresh_token;
    }
    return session;
  }

  async get(identityId: string): Promise<Identity> {
    return stripHash(await this.dir.get(identityId));
  }

  async getByIdentifier(identifier: string): Promise<Identity> {
    return stripHash(await this.dir.getByIdentifier(identifier));
  }

  async listByIds(identityIds: string[]): Promise<Identity[]> {
    return (await this.dir.listByIds(identityIds)).map(stripHash);
  }

  /** 只落影子目录：昵称/头像等展示性资料由宿主管理，不回写远端。 */
  async updateProfile(identityId: string, req: UpdateProfileRequest): Promise<Identity> {
    const fields: IdentityUpdate = {};
    if (req.displayName !== undefined) {
      fields.displayName = req.displayName;
    }
    if (req.email !== undefined) {
      fields.email = req.email;
    }
    if (req.phone !== undefined) {
      fields.phone = req.phone;
    }
    if (req.avatar !== undefined) {
      fields.avatar = req.avatar;
    }
    if (req.attributes !== undefined) {
      const rec = await this.dir.get(identityId);
      fields.attributes = { ...(rec.attributes ?? {}), ...req.attributes };
    }
    if (Object.keys(fields).length === 0) {
      return this.get(identityId);
    }
    await this.dir.update(identityId, fields);
    return this.get(identityId);
  }

  /** 先以旧密登录远端完成校验，再走管理面重置（远端无自助改密端点集成）。 */
  async changePassword(identityId: string, req: ChangePasswordRequest): Promise<void> {
    if (!req.newPassword) {
      throw ERR_BAD_REQUEST;
    }
    const rec = await this.dir.get(identityId);
    await this.client.login(rec.identifier, req.oldPassword);
    await this.resetPasswordFor(rec, req.newPassword);
  }

  async resetPassword(identityId: string, newPassword: string): Promise<void> {
    if (!newPassword) {
      throw ERR_BAD_REQUEST;
    }
    const rec = await this.dir.get(identityId);
    await this.resetPasswordFor(rec, newPassword);
  }

  private async resetPasswordFor(rec: IdentityRecord, newPassword: string): Promise<void> {
    const userId = await this.resolveUiamUserId(rec);
    await this.client.resetPassword(userId, newPassword);
  }

  /** 取远端 membership uuid：影子行缓存优先，否则按 external_id 反查并回写缓存。 */
  private async resolveUiamUserId(rec: IdentityRecord): Promise<string> {
    const cached = rec.attributes?.uiam_user_id;
    if (typeof cached === 'string' && cached) {
      return cached;
    }
    const id = await this.client.findUserIdByFilter(rec.id);
    const merged = { ...(rec.attributes ?? {}), uiam_user_id: id };
    await this.dir.update(rec.id, { attributes: merged });
    return id;
  }

  async verifyMfa(mfaToken: string, code: string): Promise<IamSession> {
    if (!mfaToken || !code) {
      throw ERR_BAD_REQUEST;
    }
    const res = await this.client.verifyMfa(mfaToken, code);
    this.throwIfPending(res);
    // 身份标识优先平台用户名（与影子行 identifier 同域；0.4.4 与 verify 对齐）。
    const identifier = res.user.username || res.user.phone;
    if (!identifier) {
      throw newIamError(401, 'uiam: MFA 响应缺少身份标识（username/phone）');
    }
    return this.sessionFromLoginResult(res, identifier);
  }

  /** 多租户选择登录：免密（selectionToken）或重登（identifier+password）二选一。 */
  async selectTenant(req: SelectTenantRequest): Promise<IamSession> {
    if (!req.tenantCode) {
      throw ERR_BAD_REQUEST;
    }
    if (!req.selectionToken && (!req.identifier || !req.password)) {
      throw ERR_BAD_REQUEST;
    }
    const res = await this.client.selectTenant({
      identifier: req.identifier,
      password: req.password,
      tenantCode: req.tenantCode,
      spaceCode: req.spaceCode,
      selectionToken: req.selectionToken,
    });
    this.throwIfPending(res);
    // sessionFromLoginResult 内部已优先 res.user.username；此处保留请求标识兜底。
    const identifier = req.identifier || res.user.username || res.user.phone;
    return this.sessionFromLoginResult(res, identifier);
  }

  /** 凭证权威在远端身份服务，本地无凭据可代签。 */
  async exchangeSession(_identifier: string): Promise<never> {
    throw ERR_NOT_IMPLEMENTED;
  }

  /**
   * 外部身份静默建档（get-or-create 信任缝，0.6.0 增强）：未命中 → 建影子行
   * （空口令摘要）并推送远端建号（external_id=影子行 uuid 幂等）；唯一键
   * 冲突 → 读既有行转回填路径（幂等重推收敛）。新建/冲突返回的 attributes 恒
   * 携带 uiam_user_id 与 uiam_membership_id（建号响应的 membership uuid，逐字
   * 键名——宿主 provisioning 回填 tenant_memberships.uiam_membership_id 依赖）。
   * 命中仅回填空缺（displayName/avatar/attributes 键级合并，与 local 引擎
   * ensureIdentity 同构）。推送失败仅告警不阻断——本地投影已写，待补推自愈
   * （同 register 口径）。
   */
  async ensureIdentity(req: EnsureIdentityRequest): Promise<Identity> {
    if (!req || req.identifier === '') {
      throw ERR_BAD_REQUEST;
    }
    const created: IdentityRecord = {
      id: crypto.randomUUID(),
      identifier: req.identifier,
      displayName: req.displayName ?? '',
      email: '',
      phone: '',
      avatar: req.avatar ?? '',
      status: STATUS_NORMAL,
      attributes: req.attributes ? { ...req.attributes } : undefined,
      passwordHash: '',
    };
    let rec: IdentityRecord;
    try {
      await this.dir.create(created);
      rec = created;
    } catch (err) {
      if (!isCode(err, 409)) {
        throw err;
      }
      // 并发建档/既有 identifier 撞唯一键：读既有行转回填路径（幂等重推收敛）。
      rec = await this.dir.getByIdentifier(req.identifier);
    }
    return this.pushAndBackfillIdentity(rec, req);
  }

  /**
   * ensureIdentity 的建号推送 + 回填：双键（uiam_user_id/uiam_membership_id）
   * 同源回填 membership uuid；与 register.pushNewUser 的差别在无口令、双键、
   * 空缺补齐。推送/回填失败均仅告警——本地投影已写，待补推自愈。
   */
  private async pushAndBackfillIdentity(
    rec: IdentityRecord,
    req: EnsureIdentityRequest,
  ): Promise<Identity> {
    const fields: IdentityUpdate = {};
    // 命中仅回填空缺：既有值为空且请求值非空才进更新（不覆盖宿主既有资料）。
    if (req.displayName && rec.displayName === '') {
      fields.displayName = req.displayName;
      rec.displayName = req.displayName;
    }
    if (req.avatar && rec.avatar === '') {
      fields.avatar = req.avatar;
      rec.avatar = req.avatar;
    }
    let membershipId = '';
    try {
      membershipId = await this.client.batchImportUser({
        username: rec.identifier,
        externalId: rec.id,
        displayName: rec.displayName,
        email: rec.email,
        phone: rec.phone,
      });
    } catch (err) {
      this.log(`[uiam] 建号推送失败(本地投影已写,待补推自愈): identifier=${rec.identifier} external_id=${rec.id} 原因=${String(err)}`);
    }
    if (membershipId) {
      const merged = { ...(rec.attributes ?? {}), uiam_user_id: membershipId, uiam_membership_id: membershipId };
      rec.attributes = merged;
      fields.attributes = merged;
    }
    if (Object.keys(fields).length > 0) {
      try {
        await this.dir.update(rec.id, fields);
      } catch (err) {
        this.log(`[uiam] uiam ids 回填失败(待补推自愈): identity=${rec.id} membership=${membershipId} 原因=${String(err)}`);
      }
    }
    return stripHash(rec);
  }

  /** 角色归属与治理在远端侧（roles API 尚未集成），宿主不应也不需要在本侧写角色。 */
  async assignRoles(_identityId: string, _roleNames: string[]): Promise<void> {
    throw ERR_NOT_IMPLEMENTED;
  }

  async listRoleNames(_identityId: string): Promise<never> {
    throw ERR_NOT_IMPLEMENTED;
  }

    /**
   * 登录类响应的中间态门（mfa→tenant→space，对位远端服务端 pendingFrom 的判定序）：
   * Login/VerifyMfa/SelectTenant 三口同口径——任一登录类端点都可能回中间态。
   */
  private throwIfPending(res: LoginResult): void {
    if (res.requiresMfa) {
      throw new IamPendingError({ code: 401, kind: PENDING_MFA, mfaToken: res.mfaToken });
    }
    if (res.requiresTenantSelection) {
      throw new IamPendingError({
        code: 409,
        kind: PENDING_TENANT_SELECTION,
        selectionToken: res.selectionToken,
        availableTenants: res.availableTenants,
      });
    }
    if (res.requiresSpaceSelection) {
      throw new IamPendingError({
        code: 409,
        kind: PENDING_SPACE_SELECTION,
        availableSpaces: res.availableSpaces,
      });
    }
  }

  /**
   * Login/VerifyMfa/SelectTenant 共用会话收尾：影子行补建（缺失不阻断）+ 过期计算。
   * 平台上下文透传（0.4.1，宿主 enterprise 链路消费面）：refreshToken 原样、
   * principal.tenantCode 取登录用户当前租户、spaceId 以瞬态键挂 attributes
   * （只进会话不落影子存储）。
   */
  private async sessionFromLoginResult(res: LoginResult, identifier: string): Promise<IamSession> {
    // 影子定位优先平台用户名（res.user.username 与存量行 username 同域）；
    // 登录输入（identifier 形参）可能是 email/手机号，仅作平台未回用户名时的兜底。
    const rec = await this.ensureShadow(res.user, res.user.username || identifier);
    const ttlMs = res.expiresIn > 0 ? res.expiresIn * 1000 : FALLBACK_SESSION_MS;
    const attributes = { ...(rec.attributes ?? {}) };
    if (res.user.spaceId) {
      attributes.uiam_space_id = res.user.spaceId;
    }
    const session: IamSession = {
      token: res.accessToken,
      expiresAt: new Date(this.now().getTime() + ttlMs).toISOString(),
      principal: {
        ...stripHash(rec),
        attributes,
        sessionId: '',
        permissionCodes: [],
        tier: '',
        tenantCode: res.user.tenantCode,
        dataScope: '',
        principalType: '',
      },
    };
    if (res.refreshToken) {
      session.refreshToken = res.refreshToken;
    }
    return session;
  }


  private async ensureShadow(user: UserInfo, identifier: string): Promise<IdentityRecord> {
    try {
      return await this.dir.getByIdentifier(identifier);
    } catch (err) {
      if (!isCode(err, 404)) {
        throw err;
      }
      return this.createShadow(user, identifier);
    }
  }

  private async createShadow(user: UserInfo, identifier: string): Promise<IdentityRecord> {
    const displayName = user.nickname || user.username;
    const rec: IdentityRecord = {
      id: crypto.randomUUID(),
      identifier,
      displayName,
      email: user.email,
      phone: user.phone,
      avatar: user.avatar,
      status: STATUS_NORMAL,
      attributes: { uiam_user_id: user.userId },
      passwordHash: '',
    };
    try {
      await this.dir.create(rec);
      return rec;
    } catch (err) {
      if (!isCode(err, 409)) {
        throw err;
      }
      // 并发补建撞唯一键：退回读取。
      return this.dir.getByIdentifier(identifier);
    }
  }
}

export type { TenantRef };
