/**
 * 远端身份服务端点投影（对位 Go kit 的 sdkclient.go；wire 契约对位 Go kit
 * 同类实现，snake_case on wire ↔ camelCase in kit）。
 *
 * 认证面（用户令牌）：登录、MFA 校验、租户/空间选择、登出、权限码查询等端点。
 * 管理面（S2S 机器令牌）：client_credentials 取令牌；批量建号（幂等键
 * external_id）、按 external_id 反查、重置密码等端点。
 */

import { newIamError, type SpaceRef, type TenantRef } from '../api/errors.ts';
import type { NormalizedUiamConfig } from './config.ts';
import type { ProgrammaticDecisionContext } from './agent.ts';
import { S2STokenManager, UiamHttp } from './http.ts';

export interface UserInfo {
  userId: string;
  username: string;
  nickname: string;
  email: string;
  phone: string;
  avatar: string;
  tenantCode: string;
  /** 当前空间（SPACE_MODEL 感知部署透传；wire user.space_id）。 */
  spaceId: string;
}

export interface LoginResult {
  accessToken: string;
  /** 平台刷新令牌透传（wire refresh_token；宿主 enterprise 链路消费）。 */
  refreshToken: string;
  expiresIn: number;
  user: UserInfo;
  requiresTenantSelection: boolean;
  selectionToken: string;
  availableTenants: TenantRef[];
  requiresMfa: boolean;
  mfaToken: string;
  /** 空间选择中间态（0.4.1；对位远端服务端既有 pendingFrom 的 space 分支）。 */
  requiresSpaceSelection: boolean;
  availableSpaces: SpaceRef[];
}

export interface SelectTenantArgs {
  identifier?: string;
  password?: string;
  tenantCode: string;
  spaceCode?: string;
  selectionToken?: string;
}

export interface ImportUser {
  username: string;
  externalId: string;
  displayName?: string;
  email?: string;
  phone?: string;
  password?: string;
}

/** 实例化 Agent 入参（对位远端服务端对应端点；templateUuid 与 templateCode 二选一）。 */
export interface InstantiateAgentArgs {
  templateUuid?: string;
  templateCode?: string;
  templateVersion?: string;
  agentCode?: string;
  displayName?: string;
  description?: string;
  ownerTeamUuid?: string;
  ownerUserUuid: string;
  aic?: string;
  externalAgentSystem?: string;
  externalAgentId?: string;
  spaceId?: string;
}

export interface AgentRecord {
  id: string;
  agentCode: string;
  displayName: string;
  description: string;
  lifecycleStatus: string;
  autonomyLevel: string;
  spaceId: string;
  applicationId: string;
  allowDelegation: boolean;
  maxDelegationDepth: number | null;
  effectiveMaxTokenTtlSeconds: number | null;
  effectiveBoundary: Record<string, unknown> | null;
  lastReviewedAt: string | null;
  externalAgent: { system: string; id: string } | null;
  aic: { aic: string; status: string } | null;
  template: { uuid: string; code: string; name: string; version: string } | null;
  tenantId: string;
}

export interface UnifiedDecisionArgs {
  bearerToken: string;
  toolName?: string;
  actionArgs?: Record<string, unknown>;
  originalPath?: string;
  originalMethod?: string;
  resource?: string;
  mandateToken?: string;
  bizRef?: string;
  dpopProof?: string;
}

export interface UnifiedDecisionResult {
  allowed: boolean;
  decisionId: string;
  reason: string | null;
  remediation: string | null;
  remediationData: Record<string, unknown> | null;
  obligations: Record<string, unknown> | null;
}

export interface RagSearchFilterArgs {
  subjectMembershipUuid?: string;
  agentUuid?: string;
  spaceUuid?: string;
  action?: string;
  objectType?: string;
  maxDataClassification?: string;
}

export interface RagSearchFilterResult {
  tenantCode: string;
  spaceUuid: string | null;
  allowed: boolean;
  dataScope: string;
  allowedOrgIds: string[];
  allowedRoleCodes: string[];
  maxClassification: string | null;
  allowedClassificationLevels: string[];
  rebacObjectIds: string[] | null;
  filterPredicate: Record<string, unknown>;
}

export interface RagDocumentCandidate {
  documentId: string;
  spaceUuid?: string;
  orgUuid?: string;
  ownerMembershipUuid?: string;
  classification?: string;
  allowedMembershipUuids?: string[];
  allowedRoleCodes?: string[];
}

export interface RagFilterDocumentsResult {
  allowedDocumentIds: string[];
  deniedDocumentIds: string[];
  totalInput: number;
  totalAllowed: number;
}

export interface WorkloadTokenExchangeResult {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  agentId: string;
  agentCode: string;
  autonomyLevel: string;
  workloadSubject: string;
  workloadIssuer: string;
}

export interface EphemeralSubTokenResult {
  subToken: string;
  parentAgentUuid: string;
  taskId: string;
  subAgentRole: string;
  grantedScopes: string[];
  delegationMode: string;
  expiresIn: number;
  expiresAt: string;
}

export interface AgentLeastPrivilegeResult {
  agentId: string;
  agentCode: string;
  currentAutonomyLevel: string;
  recommendedAutonomyLevel: string;
  unusedPermissions: string[];
  summary: string;
}

export interface InstantiateAgentResult {
  agent: AgentRecord;
  clientId: string;
  /** 仅首次创建返回一次性明文；幂等命中既有实例时为 null。 */
  clientSecret: string | null;
}

export interface AgentCredentialResult {
  clientId: string;
  clientSecret: string | null;
  secretExposedAt: string;
}

/** 运行期出站决策入参（对位远端服务端对应端点）。 */
export interface OutboundAuthorizeArgs {
  toolName: string;
  providerCode?: string;
  agentUuid?: string;
  subjectMembershipUuid?: string;
  requiredScopes?: string[];
  actionArgs?: Record<string, unknown>;
  redirectUri?: string;
  bizRef?: string;
  mandateToken?: string;
  toolRiskLevel?: string;
  toolCategory?: string;
  context?: ProgrammaticDecisionContext;
}

export interface OutboundCredentialPayload {
  accessToken: string;
  tokenType: string;
  expiresAt: string | null;
  scopes: string[];
}

export interface OutboundConsentPayload {
  authorizeUrl: string;
  providerCode: string;
  requiredScopes: string[];
  expiresIn: number;
}

/**
 * remediation 载荷（camelCase 消费面镜像；对位远端出站授权响应的
 * remediation 九键，nullability 同 wire 镜像 ProgrammaticRemediation）。与
 * credential/consent 同风格：本接口是消费面类型，运行时映射仅回传服务端给出的键。
 */
export interface OutboundRemediationPayload {
  type: string;
  approvalId?: string | null;
  approvalUrl?: string | null;
  approverRouting?: string | null;
  sodEnforced?: boolean | null;
  argsSha256?: string | null;
  consentUrl?: string | null;
  providerCode?: string | null;
  retryAfterSeconds?: number | null;
}

export interface OutboundAuthorizeResult {
  decision: string;
  decisionId: string;
  reason: string | null;
  obligations: Record<string, unknown> | null;
  toolName: string;
  providerCode: string | null;
  credential: OutboundCredentialPayload | null;
  consent: OutboundConsentPayload | null;
  remediation: OutboundRemediationPayload | null;
}

export interface OutboundAuthorizeUrlResult {
  authorizeUrl: string;
  state: string;
  expiresIn: number;
}

export interface OutboundGrantRecord {
  id: string;
  providerCode: string;
  providerDisplayName: string;
  membershipUuid: string;
  agentUuid: string | null;
  tokenType: string;
  grantedScopes: string[];
  expiresAt: string | null;
  externalAccountId: string | null;
  status: string;
  lastRefreshedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string | null;
}

/**
 * Tool PEP 清单同步请求体（工具提供方 Manifest，wire snake_case；对位远端
 * manifest 登记端点）。字面量联合仅为文档化钉定值。
 */
export interface ToolProviderManifest {
  /** 清单协议版本（请求体键 1，当前钉定 `utis/1.0`）。 */
  schema_version: 'utis/1.0' | string;
  /** 提供方形态（规范词表：native_dual_mode / legacy_bridge / outbound_gateway）。 */
  provider_type: 'native_dual_mode' | 'legacy_bridge' | 'outbound_gateway' | string;
  display_name: string;
  /** 出站资源指示符（与 PDP 裁决 resource 同源）。 */
  resource_indicator: string;
  mcp_endpoint?: string | null;
  rest_base_url?: string | null;
  space_code?: string | null;
  /** Space 权限码目录（permissions[]）。 */
  permissions: Array<{ code: string; name: string; group?: string | null }>;
  /** 托管工具清单（tools[] 全键）。 */
  tools: Array<{
    name: string;
    local_name?: string | null;
    display_name?: string | null;
    description?: string | null;
    category?: string | null;
    risk_level?: string;
    required_permission?: string | null;
    data_classification?: string | null;
    outbound_provider_code?: string | null;
    input_schema?: Record<string, unknown> | null;
    default_obligations?: Record<string, unknown> | null;
  }>;
}

/** 清单同步结果（wire snake_case，逐键钉定）。 */
export interface ToolProviderManifestSyncResult {
  /** 提供方 UUID（服务端 UUIDv7 字符串形态）。 */
  provider_uuid: string;
  tools_created: number;
  tools_updated: number;
  tools_marked_stale: number;
  permissions_synced: number;
  manifest_hash: string;
}

/** Tool Provider 摘要（wire snake_case，data[] 7 键）。 */
export interface ToolProviderSummary {
  code: string;
  display_name: string;
  provider_type: string;
  resource_indicator: string;
  mcp_endpoint: string | null;
  rest_base_url: string | null;
  tool_count: number;
}

interface OutboundGrantWire {
  id?: string | null;
  provider_code?: string | null;
  provider_display_name?: string | null;
  membership_uuid?: string | null;
  agent_uuid?: string | null;
  token_type?: string | null;
  granted_scopes?: string[] | null;
  expires_at?: string | null;
  external_account_id?: string | null;
  status?: string | null;
  last_refreshed_at?: string | null;
  last_used_at?: string | null;
  created_at?: string | null;
}

function outboundGrantRecordOf(w: OutboundGrantWire | null | undefined): OutboundGrantRecord {
  return {
    id: w?.id ?? '',
    providerCode: w?.provider_code ?? '',
    providerDisplayName: w?.provider_display_name ?? '',
    membershipUuid: w?.membership_uuid ?? '',
    agentUuid: w?.agent_uuid ?? null,
    tokenType: w?.token_type ?? '',
    grantedScopes: w?.granted_scopes ?? [],
    expiresAt: w?.expires_at ?? null,
    externalAccountId: w?.external_account_id ?? null,
    status: w?.status ?? '',
    lastRefreshedAt: w?.last_refreshed_at ?? null,
    lastUsedAt: w?.last_used_at ?? null,
    createdAt: w?.created_at ?? null,
  };
}

interface AgentWire {
  id?: string | null;
  agent_code?: string | null;
  display_name?: string | null;
  description?: string | null;
  lifecycle_status?: string | null;
  autonomy_level?: string | null;
  space_id?: string | null;
  application_id?: string | null;
  allow_delegation?: boolean | null;
  max_delegation_depth?: number | null;
  effective_max_token_ttl_seconds?: number | null;
  effective_boundary?: Record<string, unknown> | null;
  last_reviewed_at?: string | null;
  external_agent?: { system?: string | null; id?: string | null } | null;
  aic?: { aic?: string | null; status?: string | null } | null;
  template?: { uuid?: string | null; code?: string | null; name?: string | null; version?: string | null } | null;
  tenant_id?: string | null;
}

function agentRecordOf(w: AgentWire | null | undefined): AgentRecord {
  return {
    id: w?.id ?? '',
    agentCode: w?.agent_code ?? '',
    displayName: w?.display_name ?? '',
    description: w?.description ?? '',
    lifecycleStatus: w?.lifecycle_status ?? '',
    autonomyLevel: w?.autonomy_level ?? 'L1_SUPERVISED',
    spaceId: w?.space_id ?? '',
    applicationId: w?.application_id ?? '',
    allowDelegation: w?.allow_delegation ?? false,
    maxDelegationDepth: w?.max_delegation_depth ?? null,
    effectiveMaxTokenTtlSeconds: w?.effective_max_token_ttl_seconds ?? null,
    effectiveBoundary: w?.effective_boundary ?? null,
    lastReviewedAt: w?.last_reviewed_at ?? null,
    externalAgent:
      w?.external_agent && (w.external_agent.system || w.external_agent.id)
        ? { system: w.external_agent.system ?? '', id: w.external_agent.id ?? '' }
        : null,
    aic:
      w?.aic && (w.aic.aic || w.aic.status)
        ? { aic: w.aic.aic ?? '', status: w.aic.status ?? '' }
        : null,
    template:
      w?.template && (w.template.uuid || w.template.code)
        ? {
            uuid: w.template.uuid ?? '',
            code: w.template.code ?? '',
            name: w.template.name ?? '',
            version: w.template.version ?? '',
          }
        : null,
    tenantId: w?.tenant_id ?? '',
  };
}

interface LoginWire {
  access_token?: string;
  refresh_token?: string | null;
  expires_in?: number;
  user?: {
    user_id?: string;
    username?: string;
    nickname?: string | null;
    email?: string | null;
    phone?: string | null;
    avatar?: string | null;
    tenant_code?: string | null;
    space_id?: string | null;
  } | null;
  requires_tenant_selection?: boolean;
  selection_token?: string | null;
  available_tenants?: { id: string; code: string; name: string; logo?: string | null }[] | null;
  requires_mfa?: boolean;
  mfa_token?: string | null;
  requires_space_selection?: boolean;
  available_spaces?: { id: string; code: string; name: string; tenant_id: string }[] | null;
}

function userInfoOf(u: LoginWire['user']): UserInfo {
  return {
    userId: u?.user_id ?? '',
    username: u?.username ?? '',
    nickname: u?.nickname ?? '',
    email: u?.email ?? '',
    phone: u?.phone ?? '',
    avatar: u?.avatar ?? '',
    tenantCode: u?.tenant_code ?? '',
    spaceId: u?.space_id ?? '',
  };
}

function loginResultOf(w: LoginWire): LoginResult {
  return {
    accessToken: w.access_token ?? '',
    refreshToken: w.refresh_token ?? '',
    expiresIn: w.expires_in ?? 0,
    user: userInfoOf(w.user),
    requiresTenantSelection: w.requires_tenant_selection ?? false,
    selectionToken: w.selection_token ?? '',
    availableTenants: (w.available_tenants ?? []).map((t) => ({
      id: t.id,
      code: t.code,
      name: t.name,
      logo: t.logo ?? '',
    })),
    requiresMfa: w.requires_mfa ?? false,
    mfaToken: w.mfa_token ?? '',
    requiresSpaceSelection: w.requires_space_selection ?? false,
    availableSpaces: (w.available_spaces ?? []).map((sp) => ({
      id: sp.id,
      code: sp.code,
      name: sp.name,
      tenantId: sp.tenant_id,
    })),
  };
}

export class UiamClient {
  private readonly http: UiamHttp;
  private readonly s2s: S2STokenManager;

  constructor(norm: NormalizedUiamConfig, http: UiamHttp, s2s: S2STokenManager) {
    void norm;
    this.http = http;
    this.s2s = s2s;
  }

  /** 登录（租户上下文由 X-Tenant-Code 头承载，与各语言 SDK 口径一致）。 */
  async login(identifier: string, password: string): Promise<LoginResult> {
    const wire = (await this.http.request('POST', '/v1/login', {
      json: { identifier, password },
    })) as LoginWire;
    return loginResultOf(wire);
  }

  async verifyMfa(mfaToken: string, code: string): Promise<LoginResult> {
    const wire = (await this.http.request('POST', '/v1/auth/mfa/verify', {
      json: { mfa_token: mfaToken, code },
    })) as LoginWire;
    return loginResultOf(wire);
  }

  async selectTenant(req: SelectTenantArgs): Promise<LoginResult> {
    // 空串键不上 wire（对位 Kotlin kit 同类实现的 null 分流：平台以
    // selectionToken != null 判定免密/重登路径，空串会把重登误路由到免密分支）。
    const payload: Record<string, string> = { tenant_code: req.tenantCode };
    if (req.identifier) payload.identifier = req.identifier;
    if (req.password) payload.password = req.password;
    if (req.spaceCode) payload.space_code = req.spaceCode;
    if (req.selectionToken) payload.selection_token = req.selectionToken;
    const wire = (await this.http.request('POST', '/v1/login/select-tenant', {
      json: payload,
    })) as LoginWire;
    return loginResultOf(wire);
  }

  async logout(bearer: string): Promise<void> {
    await this.http.request('POST', '/v1/logout', { bearer });
  }

  /** 当前登录用户扁平权限码列表（空码剔除）。 */
  async permissions(bearer: string): Promise<string[]> {
    const wire = (await this.http.request('GET', '/v1/user/permissions', {
      bearer,
    })) as { code?: string }[];
    return wire.filter((p) => p.code).map((p) => p.code!);
  }

  /** 建号推送（单条批导；远端按 external_id 幂等）。返回 membership uuid；逐条 FAILED → 409。 */
  async batchImportUser(u: ImportUser): Promise<string> {
    const machine = await this.s2s.token();
    // 展示性字段空值不上 wire（对位 Go kit 同类实现的 omitempty——服务端按缺省回退，而非存空串）。
    const payload: Record<string, string> = {
      username: u.username,
      external_id: u.externalId,
      member_type: 'EXTERNAL',
    };
    if (u.displayName) payload.display_name = u.displayName;
    if (u.email) payload.email = u.email;
    if (u.phone) payload.phone = u.phone;
    if (u.password) payload.password = u.password;
    const wire = (await this.http.request('POST', '/admv1/users/batch', {
      bearer: machine,
      json: { users: [payload] },
    })) as { items?: { status?: string; membership_id?: string; message?: string }[] };
    if (wire.items?.length === 1) {
      const item = wire.items[0]!;
      if (item.status === 'FAILED') {
        throw newIamError(409, `uiam: 建号失败: ${item.message ?? ''}`);
      }
      return item.membership_id ?? '';
    }
    return '';
  }

  /** 按 external_id 反查 membership uuid；空结果 → 404。 */
  async findUserIdByFilter(externalId: string): Promise<string> {
    const machine = await this.s2s.token();
    const wire = (await this.http.request(
      'GET',
      `/admv1/users?filter=${encodeURIComponent(`external_id==${externalId}`)}&size=1`,
      { bearer: machine },
    )) as { data?: { id?: string }[] };
    if (!wire.data?.length || !wire.data[0]!.id) {
      throw newIamError(404, 'uiam: external_id 未命中');
    }
    return wire.data[0]!.id;
  }

  /** 管理面重置密码（请求体 new_password，与远端服务端 wire 键同名锁死）。 */
  async resetPassword(userId: string, newPassword: string): Promise<void> {
    const machine = await this.s2s.token();
    await this.http.request('POST', `/admv1/users/${encodeURIComponent(userId)}/reset-password`, {
      bearer: machine,
      json: { new_password: newPassword },
    });
  }

  /**
   * 实例化 Agent（同 external_agent_system + external_agent_id 重试幂等，
   * 幂等命中时 clientSecret 为 null）。
   */
  async instantiateAgent(req: InstantiateAgentArgs): Promise<InstantiateAgentResult> {
    const machine = await this.s2s.token();
    const payload: Record<string, string> = { owner_user_uuid: req.ownerUserUuid };
    if (req.templateUuid) payload.template_uuid = req.templateUuid;
    if (req.templateCode) payload.template_code = req.templateCode;
    if (req.templateVersion) payload.template_version = req.templateVersion;
    if (req.agentCode) payload.agent_code = req.agentCode;
    if (req.displayName) payload.display_name = req.displayName;
    if (req.description) payload.description = req.description;
    if (req.ownerTeamUuid) payload.owner_team_uuid = req.ownerTeamUuid;
    if (req.aic) payload.aic = req.aic;
    if (req.externalAgentSystem) payload.external_agent_system = req.externalAgentSystem;
    if (req.externalAgentId) payload.external_agent_id = req.externalAgentId;
    if (req.spaceId) payload.space_id = req.spaceId;

    const wire = (await this.http.request('POST', '/admv1/agents', {
      bearer: machine,
      json: payload,
    })) as { agent?: AgentWire; client_id?: string | null; client_secret?: string | null };
    return {
      agent: agentRecordOf(wire.agent),
      clientId: wire.client_id ?? '',
      clientSecret: wire.client_secret ?? null,
    };
  }

  /** 查询单个 Agent 详情（远端管理面详情端点）。 */
  async getAgent(agentId: string): Promise<AgentRecord> {
    const machine = await this.s2s.token();
    const wire = (await this.http.request('GET', `/admv1/agents/${encodeURIComponent(agentId)}`, {
      bearer: machine,
    })) as AgentWire;
    return agentRecordOf(wire);
  }

  /** 按外部系统 + 外部主键反查 Agent（未命中返回 null）。 */
  async findAgentByExternalId(externalSystem: string, externalAgentId: string): Promise<AgentRecord | null> {
    const machine = await this.s2s.token();
    const filter = `external_agent_system==${externalSystem};external_agent_id==${externalAgentId}`;
    const wire = (await this.http.request(
      'GET',
      `/admv1/agents?filter=${encodeURIComponent(filter)}&size=1`,
      { bearer: machine },
    )) as { data?: AgentWire[] };
    if (!wire.data?.length) {
      return null;
    }
    return agentRecordOf(wire.data[0]);
  }

  /** 停用 Agent（远端管理面对应端点）。 */
  async suspendAgent(agentId: string): Promise<AgentRecord> {
    const machine = await this.s2s.token();
    const wire = (await this.http.request('POST', `/admv1/agents/${encodeURIComponent(agentId)}/suspend`, {
      bearer: machine,
    })) as AgentWire;
    return agentRecordOf(wire);
  }

  /** 激活 Agent（远端管理面对应端点）。 */
  async activateAgent(agentId: string): Promise<AgentRecord> {
    const machine = await this.s2s.token();
    const wire = (await this.http.request('POST', `/admv1/agents/${encodeURIComponent(agentId)}/activate`, {
      bearer: machine,
    })) as AgentWire;
    return agentRecordOf(wire);
  }

  /** 退役 Agent（终态不可逆）。 */
  async retireAgent(agentId: string): Promise<AgentRecord> {
    const machine = await this.s2s.token();
    const wire = (await this.http.request('POST', `/admv1/agents/${encodeURIComponent(agentId)}/retire`, {
      bearer: machine,
    })) as AgentWire;
    return agentRecordOf(wire);
  }

  /** 轮换 Agent 凭据（远端管理面对应端点）。 */
  async rotateAgentCredentials(agentId: string): Promise<AgentCredentialResult> {
    const machine = await this.s2s.token();
    const wire = (await this.http.request('POST', `/admv1/agents/${encodeURIComponent(agentId)}/rotate-credentials`, {
      bearer: machine,
    })) as { client_id?: string | null; client_secret?: string | null; secret_exposed_at?: string | null };
    return {
      clientId: wire.client_id ?? '',
      clientSecret: wire.client_secret ?? null,
      secretExposedAt: wire.secret_exposed_at ?? '',
    };
  }

  /**
   * 运行期统一出站决策与 Broker 受控取票（远端出站授权端点）。
   * 未显式传 bearer 时默认使用 S2S 机器令牌（Broker 调用方）。
   */
  async authorizeOutboundTool(req: OutboundAuthorizeArgs, bearer?: string): Promise<OutboundAuthorizeResult> {
    const token = bearer ?? (await this.s2s.token());
    const payload: Record<string, unknown> = { tool_name: req.toolName };
    if (req.providerCode !== undefined) payload.provider_code = req.providerCode;
    if (req.agentUuid !== undefined) payload.agent_uuid = req.agentUuid;
    if (req.subjectMembershipUuid !== undefined) payload.subject_membership_uuid = req.subjectMembershipUuid;
    if (req.requiredScopes !== undefined) payload.required_scopes = req.requiredScopes;
    if (req.actionArgs !== undefined) payload.action_args = req.actionArgs;
    if (req.redirectUri !== undefined) payload.redirect_uri = req.redirectUri;
    if (req.bizRef !== undefined) payload.biz_ref = req.bizRef;
    if (req.mandateToken !== undefined) payload.mandate_token = req.mandateToken;
    if (req.toolRiskLevel !== undefined) payload.tool_risk_level = req.toolRiskLevel;
    if (req.toolCategory !== undefined) payload.tool_category = req.toolCategory;
    if (req.context !== undefined) payload.context = req.context;

    const wire = (await this.http.request('POST', '/v1/agents/outbound/authorize', {
      bearer: token,
      json: payload,
    })) as {
      decision?: string | null;
      decision_id?: string | null;
      reason?: string | null;
      obligations?: Record<string, unknown> | null;
      tool_name?: string | null;
      provider_code?: string | null;
      credential?: {
        access_token?: string | null;
        token_type?: string | null;
        expires_at?: string | null;
        scopes?: string[] | null;
      } | null;
      consent?: {
        authorize_url?: string | null;
        provider_code?: string | null;
        required_scopes?: string[] | null;
        expires_in?: number | null;
      } | null;
      remediation?: {
        type?: string | null;
        approval_id?: string | null;
        approval_url?: string | null;
        approver_routing?: string | null;
        sod_enforced?: boolean | null;
        args_sha256?: string | null;
        consent_url?: string | null;
        provider_code?: string | null;
        retry_after_seconds?: number | null;
      } | null;
    };

    const remediation = wire.remediation;
    return {
      decision: wire.decision ?? '',
      decisionId: wire.decision_id ?? '',
      reason: wire.reason ?? null,
      obligations: wire.obligations ?? null,
      toolName: wire.tool_name ?? '',
      providerCode: wire.provider_code ?? null,
      credential: wire.credential
        ? {
            accessToken: wire.credential.access_token ?? '',
            tokenType: wire.credential.token_type ?? 'Bearer',
            expiresAt: wire.credential.expires_at ?? null,
            scopes: wire.credential.scopes ?? [],
          }
        : null,
      consent: wire.consent
        ? {
            authorizeUrl: wire.consent.authorize_url ?? '',
            providerCode: wire.consent.provider_code ?? '',
            requiredScopes: wire.consent.required_scopes ?? [],
            expiresIn: wire.consent.expires_in ?? 600,
          }
        : null,
      // wire→camel 镜像（OutboundRemediationPayload；仅回传服务端给出的键，
      // 缺省键不落 undefined 噪音）。
      remediation: remediation
        ? {
            type: remediation.type ?? '',
            ...(remediation.approval_id != null ? { approvalId: remediation.approval_id } : {}),
            ...(remediation.approval_url != null ? { approvalUrl: remediation.approval_url } : {}),
            ...(remediation.approver_routing != null
              ? { approverRouting: remediation.approver_routing }
              : {}),
            ...(remediation.sod_enforced != null ? { sodEnforced: remediation.sod_enforced } : {}),
            ...(remediation.args_sha256 != null ? { argsSha256: remediation.args_sha256 } : {}),
            ...(remediation.consent_url != null ? { consentUrl: remediation.consent_url } : {}),
            ...(remediation.provider_code != null ? { providerCode: remediation.provider_code } : {}),
            ...(remediation.retry_after_seconds != null
              ? { retryAfterSeconds: remediation.retry_after_seconds }
              : {}),
          }
        : null,
    };
  }

  /** 发起用户出站 3LO OAuth 授权（远端出站授权端点）。 */
  async startOutboundOAuth(
    userBearer: string,
    providerCode: string,
    opts?: { agentUuid?: string; scopes?: string[]; redirectUri?: string },
  ): Promise<OutboundAuthorizeUrlResult> {
    const payload: Record<string, unknown> = {};
    if (opts?.agentUuid !== undefined) payload.agent_uuid = opts.agentUuid;
    if (opts?.scopes !== undefined) payload.scopes = opts.scopes;
    if (opts?.redirectUri !== undefined) payload.redirect_uri = opts.redirectUri;

    const wire = (await this.http.request(
      'POST',
      `/v1/user/outbound-grants/${encodeURIComponent(providerCode)}/authorize`,
      {
        bearer: userBearer,
        json: payload,
      },
    )) as { authorize_url?: string | null; state?: string | null; expires_in?: number | null };

    return {
      authorizeUrl: wire.authorize_url ?? '',
      state: wire.state ?? '',
      expiresIn: wire.expires_in ?? 600,
    };
  }

  /** SPA 提交出站 3LO OAuth 回调（远端回调端点）。 */
  async completeOutboundOAuth(userBearer: string, code: string, state: string): Promise<OutboundGrantRecord> {
    const wire = (await this.http.request('POST', '/v1/user/outbound-grants/callback', {
      bearer: userBearer,
      json: { code, state },
    })) as OutboundGrantWire;
    return outboundGrantRecordOf(wire);
  }

  /** 查询当前用户已授权出站 Grant 列表（远端列表端点）。 */
  async listUserOutboundGrants(userBearer: string): Promise<OutboundGrantRecord[]> {
    const wire = (await this.http.request('GET', '/v1/user/outbound-grants', {
      bearer: userBearer,
    })) as { data?: OutboundGrantWire[] | null };
    return (wire.data ?? []).map(outboundGrantRecordOf);
  }

  /** 撤销当前用户出站 Grant（远端撤销端点）。 */
  async revokeUserOutboundGrant(userBearer: string, grantId: string): Promise<void> {
    await this.http.request('DELETE', `/v1/user/outbound-grants/${encodeURIComponent(grantId)}`, {
      bearer: userBearer,
    });
  }

  /** 统一分层 PDP 决策端点（支持 Mandate / BizRef / DPoP / 5态 Remediation）。 */
  async decide(args: UnifiedDecisionArgs): Promise<UnifiedDecisionResult> {
    const headers: Record<string, string> = {
      'x-envoy-original-path': args.originalPath ?? '/mcp',
      'x-envoy-original-method': args.originalMethod ?? 'POST',
    };
    if (args.resource) headers['x-uiam-resource'] = args.resource;
    if (args.mandateToken) headers['X-Execution-Mandate'] = args.mandateToken;
    if (args.bizRef) headers['X-Biz-Ref'] = args.bizRef;
    if (args.dpopProof) headers['DPoP'] = args.dpopProof;
    const body = args.toolName
      ? { jsonrpc: '2.0', id: '1', method: 'tools/call', params: { name: args.toolName, arguments: args.actionArgs ?? {} } }
      : undefined;
    const wire = (await this.http.request('POST', '/v1/decisions', {
      bearer: args.bearerToken,
      headers,
      json: body,
    })) as {
      decision_id?: string;
      error?: string;
      reason?: string;
      remediation?: string;
      remediation_data?: Record<string, unknown>;
      obligations?: Record<string, unknown>;
    };
    return {
      allowed: !wire.error,
      decisionId: wire.decision_id ?? '',
      reason: wire.reason ?? null,
      remediation: wire.remediation ?? (wire.error ? 'DENY' : 'ALLOW'),
      remediationData: wire.remediation_data ?? null,
      obligations: wire.obligations ?? null,
    };
  }

  /** RAG Pre-filter 谓词下推（远端检索前过滤端点）。 */
  async ragSearchFilter(bearer: string, args: RagSearchFilterArgs): Promise<RagSearchFilterResult> {
    const wire = (await this.http.request('POST', '/v1/authz/rag/search-filter', {
      bearer,
      json: {
        subject_membership_uuid: args.subjectMembershipUuid,
        agent_uuid: args.agentUuid,
        space_uuid: args.spaceUuid,
        action: args.action ?? 'read',
        object_type: args.objectType ?? 'document',
        max_data_classification: args.maxDataClassification,
      },
    })) as {
      tenant_code?: string;
      space_uuid?: string | null;
      allowed?: boolean;
      data_scope?: string;
      allowed_org_ids?: string[];
      allowed_role_codes?: string[];
      max_classification?: string | null;
      allowed_classification_levels?: string[];
      rebac_object_ids?: string[] | null;
      filter_predicate?: Record<string, unknown>;
    };
    return {
      tenantCode: wire.tenant_code ?? '',
      spaceUuid: wire.space_uuid ?? null,
      allowed: wire.allowed ?? false,
      dataScope: wire.data_scope ?? 'SELF',
      allowedOrgIds: wire.allowed_org_ids ?? [],
      allowedRoleCodes: wire.allowed_role_codes ?? [],
      maxClassification: wire.max_classification ?? null,
      allowedClassificationLevels: wire.allowed_classification_levels ?? [],
      rebacObjectIds: wire.rebac_object_ids ?? null,
      filterPredicate: wire.filter_predicate ?? {},
    };
  }

  /** RAG Post-filter 候选文档批量精筛（远端检索后过滤端点）。 */
  async ragFilterDocuments(
    bearer: string,
    args: RagSearchFilterArgs & { documents: RagDocumentCandidate[] },
  ): Promise<RagFilterDocumentsResult> {
    const wire = (await this.http.request('POST', '/v1/authz/rag/filter-documents', {
      bearer,
      json: {
        subject_membership_uuid: args.subjectMembershipUuid,
        agent_uuid: args.agentUuid,
        space_uuid: args.spaceUuid,
        action: args.action ?? 'read',
        object_type: args.objectType ?? 'document',
        max_data_classification: args.maxDataClassification,
        documents: args.documents.map((d) => ({
          document_id: d.documentId,
          space_uuid: d.spaceUuid,
          org_uuid: d.orgUuid,
          owner_membership_uuid: d.ownerMembershipUuid,
          classification: d.classification,
          allowed_membership_uuids: d.allowedMembershipUuids,
          allowed_role_codes: d.allowedRoleCodes,
        })),
      },
    })) as {
      allowed_document_ids?: string[];
      denied_document_ids?: string[];
      total_input?: number;
      total_allowed?: number;
    };
    return {
      allowedDocumentIds: wire.allowed_document_ids ?? [],
      deniedDocumentIds: wire.denied_document_ids ?? [],
      totalInput: wire.total_input ?? 0,
      totalAllowed: wire.total_allowed ?? 0,
    };
  }

  /** Workload Identity 联邦换票（远端 workload 换票端点）。 */
  async exchangeWorkloadToken(args: {
    subjectToken: string;
    agentCode: string;
    tenantCode: string;
  }): Promise<WorkloadTokenExchangeResult> {
    const wire = (await this.http.request('POST', '/oauth2/workload-token', {
      json: {
        subject_token: args.subjectToken,
        agent_code: args.agentCode,
        tenant_code: args.tenantCode,
      },
    })) as {
      access_token?: string;
      token_type?: string;
      expires_in?: number;
      agent_id?: string;
      agent_code?: string;
      autonomy_level?: string;
      workload_subject?: string;
      workload_issuer?: string;
    };
    return {
      accessToken: wire.access_token ?? '',
      tokenType: wire.token_type ?? 'Bearer',
      expiresIn: wire.expires_in ?? 900,
      agentId: wire.agent_id ?? '',
      agentCode: wire.agent_code ?? args.agentCode,
      autonomyLevel: wire.autonomy_level ?? 'L1_SUPERVISED',
      workloadSubject: wire.workload_subject ?? '',
      workloadIssuer: wire.workload_issuer ?? '',
    };
  }

  /** 派生 Ephemeral Sub-Agent 任务态临时令牌（远端子令牌签发端点）。 */
  async issueSubAgentToken(
    bearer: string,
    args: { parentAgentUuid: string; taskId: string; subAgentRole?: string; requestedScopes?: string[]; ttlSeconds?: number },
  ): Promise<EphemeralSubTokenResult> {
    const wire = (await this.http.request('POST', '/v1/agents/sub-tokens', {
      bearer,
      json: {
        parent_agent_uuid: args.parentAgentUuid,
        task_id: args.taskId,
        sub_agent_role: args.subAgentRole ?? 'worker',
        requested_scopes: args.requestedScopes ?? [],
        ttl_seconds: args.ttlSeconds,
      },
    })) as {
      sub_token?: string;
      parent_agent_uuid?: string;
      task_id?: string;
      sub_agent_role?: string;
      granted_scopes?: string[];
      delegation_mode?: string;
      expires_in?: number;
      expires_at?: string;
    };
    return {
      subToken: wire.sub_token ?? '',
      parentAgentUuid: wire.parent_agent_uuid ?? args.parentAgentUuid,
      taskId: wire.task_id ?? args.taskId,
      subAgentRole: wire.sub_agent_role ?? 'worker',
      grantedScopes: wire.granted_scopes ?? [],
      delegationMode: wire.delegation_mode ?? 'ephemeral_sub_agent',
      expiresIn: wire.expires_in ?? 300,
      expiresAt: wire.expires_at ?? '',
    };
  }

  /** 按 taskId 级联吊销整棵 Ephemeral Sub-Agent 树（远端级联吊销端点）。 */
  async revokeSubAgentTask(bearer: string, taskId: string): Promise<void> {
    await this.http.request('DELETE', `/v1/agents/sub-tokens/tasks/${encodeURIComponent(taskId)}`, { bearer });
  }

  /** 获取 A2A Agent Card（GET /.well-known/agent-card.json）。 */
  async getAgentCard(tenantCode: string, agentCode: string): Promise<Record<string, unknown>> {
    return (await this.http.request(
      'GET',
      `/.well-known/agent-card.json?tenant_code=${encodeURIComponent(tenantCode)}&agent_code=${encodeURIComponent(agentCode)}`,
      {},
    )) as Record<string, unknown>;
  }

  /** 调整数字员工自主度分级（远端管理面对应端点）。 */
  async updateAgentAutonomy(agentUuid: string, autonomyLevel: string, reason?: string): Promise<AgentRecord> {
    const token = await this.s2s.token();
    const wire = (await this.http.request('PUT', `/admv1/agents/${encodeURIComponent(agentUuid)}/autonomy`, {
      bearer: token,
      json: { autonomy_level: autonomyLevel, ...(reason ? { reason } : {}) },
    })) as AgentWire;
    return agentRecordOf(wire);
  }

  /** 转移数字员工归属（远端管理面对应端点）。 */
  async transferAgentOwner(agentUuid: string, args: { ownerTeamUuid?: string; ownerUserUuid?: string }): Promise<AgentRecord> {
    const token = await this.s2s.token();
    const wire = (await this.http.request('POST', `/admv1/agents/${encodeURIComponent(agentUuid)}/transfer-owner`, {
      bearer: token,
      json: {
        ...(args.ownerTeamUuid ? { owner_team_uuid: args.ownerTeamUuid } : {}),
        ...(args.ownerUserUuid ? { owner_user_uuid: args.ownerUserUuid } : {}),
      },
    })) as AgentWire;
    return agentRecordOf(wire);
  }

  /** 获取数字员工最小权限收敛建议（远端管理面对应端点）。 */
  async getAgentLeastPrivilege(agentUuid: string): Promise<AgentLeastPrivilegeResult> {
    const token = await this.s2s.token();
    const wire = (await this.http.request(
      'GET',
      `/admv1/agents/${encodeURIComponent(agentUuid)}/least-privilege-recommendations`,
      { bearer: token },
    )) as {
      agent_id?: string;
      agent_code?: string;
      current_autonomy_level?: string;
      recommended_autonomy_level?: string;
      unused_permissions?: string[];
      summary?: string;
    };
    return {
      agentId: wire.agent_id ?? agentUuid,
      agentCode: wire.agent_code ?? '',
      currentAutonomyLevel: wire.current_autonomy_level ?? '',
      recommendedAutonomyLevel: wire.recommended_autonomy_level ?? '',
      unusedPermissions: wire.unused_permissions ?? [],
      summary: wire.summary ?? '',
    };
  }

  /**
   * Tool PEP：幂等同步工具提供方清单（远端 manifest 登记端点）。
   * 鉴权语义（由工具提供方的 tool_pep M2M 凭证调用）：默认 S2S 机器令牌，
   * PEP 专属凭证经 opts.bearer 传入。
   */
  async syncToolProviderManifest(
    providerCode: string,
    manifest: ToolProviderManifest,
    opts?: { bearer?: string },
  ): Promise<ToolProviderManifestSyncResult> {
    return (await this.http.request('PUT', `/v1/tool-providers/${encodeURIComponent(providerCode)}/manifest`, {
      json: manifest,
      bearer: opts?.bearer ?? (await this.s2s.token()),
    })) as ToolProviderManifestSyncResult;
  }

  /**
   * Tool PEP：查询当前租户已启用的受治理工具提供方清单（远端发现端点，
   * 解 { data: [...] } 信封；查询参数/过滤词按需增参）。
   */
  async discoverToolProviders(opts?: { bearer?: string }): Promise<ToolProviderSummary[]> {
    const wire = (await this.http.request('GET', '/v1/tool-providers/discover', {
      bearer: opts?.bearer ?? (await this.s2s.token()),
    })) as { data?: ToolProviderSummary[] | null };
    return wire.data ?? [];
  }
}
