/**
 * 远端身份服务 Agent-First 治理与编排 Broker 服务端客户端（Token Exchange / Programmatic PDP /
 * Broker Agent / Mandate Exchange / Outbound Token Vault / RAG Filter / Sub-Agent / CAEP Webhook）。
 *
 * 与远端服务端 wire 格式完全对齐（snake_case JSON、UUID-only 外部契约）。
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';

import { newIamError } from '../api/errors.ts';
import type { NormalizedUiamConfig } from './config.ts';
import { normalizeUiamConfig, type UiamConfig } from './config.ts';
import { S2STokenManager, UiamHttp } from './http.ts';

export const TOKEN_EXCHANGE_GRANT_TYPE = 'urn:ietf:params:oauth:grant-type:token-exchange';
export const ACCESS_TOKEN_TYPE = 'urn:ietf:params:oauth:token-type:access_token';
export const JWT_TOKEN_TYPE = 'urn:ietf:params:oauth:token-type:jwt';

export interface UiamTokenExchangeRequest {
  subject_token?: string;
  subject_token_type?: string;
  actor_token?: string;
  actor_token_type?: string;
  requested_token_type?: string;
  scope?: string;
  audience?: string;
  resource?: string;
  /** Broker 委托托管型数字员工 UUID（PLATFORM_HOSTED）。 */
  target_agent_uuid?: string;
  /** 外锚定执行令牌字段。 */
  principal_type?: string;
  principal_id?: string;
  tenant_id?: string;
  user_id?: string;
  extra_claims?: Record<string, unknown>;
  /** 可选覆盖配置里的 client_id / client_secret。 */
  client_id?: string;
  client_secret?: string;
  /** 覆盖 X-Tenant-Code 请求头。 */
  tenant_code?: string;
}

export interface UiamTokenExchangeResult {
  access_token: string;
  issued_token_type?: string;
  token_type?: string;
  expires_in?: number;
  scope?: string;
}

export interface UiamExternalExecutionExchangeInput {
  principalType: string;
  principalId: string;
  tenantId: string;
  userId: string;
  scope?: string;
  audience?: string;
  resource?: string;
  targetAgentUuid?: string;
  extraClaims?: Record<string, unknown>;
  tenantCode?: string;
}

export interface UiamDelegatedAgentExchangeInput {
  subjectToken: string;
  targetAgentUuid: string;
  scope?: string;
  audience?: string;
  resource?: string;
  tenantCode?: string;
}

export interface BrokerAgentUpsertRequest {
  display_name: string;
  description?: string;
  agent_code?: string;
  external_agent_system?: string;
  template_uuid?: string;
  template_code?: string;
  space_uuid?: string;
  owner_user_uuid?: string;
  owner_team_uuid?: string;
  autonomy_level?: 'L0_READONLY' | 'L1_SUPERVISED' | 'L2_BOUNDED' | 'L3_AUTONOMOUS';
  allow_delegation?: boolean;
  max_delegation_depth?: number;
  boundary_override?: Record<string, unknown>;
  max_token_ttl_override?: number;
}

export interface BrokerAgentResponse {
  agent_uuid: string;
  external_agent_id: string;
  external_agent_system?: string | null;
  agent_code?: string | null;
  display_name?: string | null;
  description?: string | null;
  hosting_mode: string;
  lifecycle_status: string;
  autonomy_level: string;
  allow_delegation: boolean;
  max_delegation_depth?: number | null;
  space_uuid?: string | null;
  template_uuid?: string | null;
  membership_uuid?: string | null;
  owner_user_uuid?: string | null;
  owner_team_uuid?: string | null;
  created: boolean;
  updated_at?: string | null;
}

export interface BrokerAgentRetireResponse {
  agent_uuid: string;
  external_agent_id: string;
  lifecycle_status: string;
  retired: boolean;
}

export interface BrokerMandateExchangeResponse {
  approval_id: string;
  mandate_token: string;
  mandate_expires_at: string;
  tool_name: string;
  action_args_hash: string;
}

export interface ProgrammaticToolDescriptor {
  name: string;
  uuid?: string;
  category?: 'builtin_shell' | 'script' | 'connector' | 'ext_mcp' | 'plugin' | 'rag' | 'workflow' | string;
  risk_level?: 'read' | 'write' | 'destructive' | 'external_egress' | string;
  target_host?: string;
}

export interface ProgrammaticResourceDescriptor {
  type?: string;
  uuid?: string;
  classification?: string;
  attributes?: Record<string, unknown>;
}

export interface ProgrammaticDecisionContext {
  biz_ref?: string;
  call_id?: string;
  session_uuid?: string;
  delegation_mode?: string;
  entry_channel?: 'web' | 'mcp_external' | 'api_s2s' | 'schedule' | string;
  caller_client_id?: string;
  client_trust_level?: 'FIRST_PARTY_WEB' | 'VERIFIED_S2S' | 'EXTERNAL_MCP_CLIENT' | 'UNTRUSTED_DCR' | string;
  interaction_mode?: 'interactive' | 'async_callback' | 'non_interactive' | string;
}

export interface ProgrammaticDecisionRequest {
  agent_uuid?: string;
  subject_membership_uuid?: string;
  action?: string;
  tool: ProgrammaticToolDescriptor;
  action_args?: Record<string, unknown>;
  resource?: ProgrammaticResourceDescriptor;
  context?: ProgrammaticDecisionContext;
  mandate_token?: string;
}

export interface ProgrammaticRemediation {
  type: string;
  approval_id?: string | null;
  approval_url?: string | null;
  approver_routing?: string | null;
  sod_enforced?: boolean | null;
  args_sha256?: string | null;
  consent_url?: string | null;
  provider_code?: string | null;
  retry_after_seconds?: number | null;
}

export type ProgrammaticDecisionVerdict =
  | 'ALLOW'
  | 'DENY'
  | 'APPROVAL_REQUIRED'
  | 'CONSENT_REQUIRED'
  | 'BUDGET_EXCEEDED';

export interface ProgrammaticDecisionResponse {
  decision_id: string;
  allowed: boolean;
  decision: ProgrammaticDecisionVerdict | string;
  reason_code?: string | null;
  reason_message?: string | null;
  effective_autonomy_level?: string | null;
  obligations?: Record<string, unknown> | null;
  remediation?: ProgrammaticRemediation | null;
  evaluated_layers: string[];
}

/**
 * 出站授权决策请求（对位 Kotlin kit 同类实现；
 * 除必填 tool_name 外全部可选；mandate/tool risk/context 与
 * Programmatic PDP 统一裁决请求同构）。
 */
export interface OutboundAuthorizeRequest {
  tool_name: string;
  provider_code?: string;
  agent_uuid?: string;
  subject_membership_uuid?: string;
  required_scopes?: string[];
  action_args?: Record<string, unknown>;
  redirect_uri?: string;
  biz_ref?: string;
  mandate_token?: string;
  tool_risk_level?: string;
  tool_category?: string;
  context?: ProgrammaticDecisionContext;
}

/**
 * 出站授权决策响应（对位远端服务端出站授权响应 wire 形状，
 * 以黄金 fixture 逐键钉死；
 * 三态 decision + credential/consent/remediation 互斥载荷）。
 */
export interface OutboundAuthorizeResponse {
  decision: string;
  decision_id: string;
  reason?: string | null;
  obligations?: Record<string, unknown> | null;
  tool_name: string;
  provider_code?: string | null;
  credential?: {
    access_token: string;
    token_type: string;
    expires_at?: string | null;
    scopes?: string[];
  } | null;
  consent?: {
    authorize_url: string;
    provider_code: string;
    required_scopes?: string[];
    expires_in?: number;
  } | null;
  remediation?: ProgrammaticRemediation | null;
}

export interface RagSearchFilterRequest {
  membership_uuid: string;
  agent_uuid?: string;
  resource_type?: string;
  action?: string;
  min_classification?: string;
}

export interface RagSearchFilterResponse {
  tenant_id?: string;
  membership_uuid?: string;
  org_uuids?: string[];
  role_codes?: string[];
  allowed_classifications?: string[];
  filters?: Record<string, unknown>;
}

export interface RagFilterDocumentsRequest {
  membership_uuid: string;
  agent_uuid?: string;
  documents: Array<{
    document_id: string;
    owner_membership_uuid?: string;
    org_uuid?: string;
    classification?: string;
    required_permissions?: string[];
    attributes?: Record<string, unknown>;
  }>;
}

export interface RagFilterDocumentsResponse {
  allowed_document_ids: string[];
  denied_document_ids?: string[];
  decisions?: Array<Record<string, unknown>>;
}

export interface SubAgentTokenIssueRequest {
  task_id: string;
  scopes?: string[];
  ttl_seconds?: number;
  audience?: string;
  max_depth?: number;
  metadata?: Record<string, unknown>;
}

export interface SubAgentTokenIssueResponse {
  sub_token: string;
  task_id: string;
  depth?: number;
  expires_at?: string;
  scopes?: string[];
}

export interface SubAgentTokenIntrospectResponse {
  active: boolean;
  task_id?: string;
  sub?: string;
  tenant_id?: string;
  scopes?: string[];
  depth?: number;
  exp?: number;
  reason?: string;
}

export interface UiamAgentCallOptions {
  /** 显式传入 Bearer 令牌（如用户委派 token）；未传时自动使用 S2S client_credentials 令牌。 */
  bearer?: string;
  /** 可选覆盖 X-Tenant-Code 请求头。 */
  tenantCode?: string;
  /** 附加请求头（如 X-Execution-Mandate / X-Biz-Ref）。 */
  headers?: Record<string, string>;
}

/**
 * RFC 8693 Token Exchange 客户端（支持人类委派 `target_agent_uuid` 与外锚定执行令牌）。
 */
export class UiamTokenExchangeClient {
  private readonly http: UiamHttp;

  constructor(configOrHttp: UiamConfig | NormalizedUiamConfig | UiamHttp, fetchImpl?: typeof fetch) {
    if (configOrHttp instanceof UiamHttp) {
      this.http = configOrHttp;
    } else {
      this.http = new UiamHttp(normalizeUiamConfig(configOrHttp), fetchImpl);
    }
  }

  async exchange(req: UiamTokenExchangeRequest): Promise<UiamTokenExchangeResult> {
    const clientId = req.client_id ?? this.http.norm.clientId;
    const clientSecret = req.client_secret ?? this.http.norm.clientSecret;
    if (!clientId || !clientSecret) {
      throw newIamError(501, 'uiam: Token Exchange 需要 clientId/clientSecret');
    }
    const form = new URLSearchParams();
    form.set('grant_type', TOKEN_EXCHANGE_GRANT_TYPE);
    form.set('client_id', clientId);
    form.set('client_secret', clientSecret);
    if (req.subject_token) {
      form.set('subject_token', req.subject_token);
      form.set('subject_token_type', req.subject_token_type ?? ACCESS_TOKEN_TYPE);
    }
    if (req.actor_token) {
      form.set('actor_token', req.actor_token);
      form.set('actor_token_type', req.actor_token_type ?? ACCESS_TOKEN_TYPE);
    }
    if (req.requested_token_type) {
      form.set('requested_token_type', req.requested_token_type);
    }
    if (req.scope) {
      form.set('scope', req.scope);
    }
    if (req.audience) {
      form.set('audience', req.audience);
    }
    if (req.resource) {
      form.set('resource', req.resource);
    }
    if (req.target_agent_uuid) {
      form.set('target_agent_uuid', req.target_agent_uuid);
    }
    if (req.principal_type) {
      form.set('principal_type', req.principal_type);
    }
    if (req.principal_id) {
      form.set('principal_id', req.principal_id);
    }
    if (req.tenant_id) {
      form.set('tenant_id', req.tenant_id);
    }
    if (req.user_id) {
      form.set('user_id', req.user_id);
    }
    if (req.extra_claims && Object.keys(req.extra_claims).length > 0) {
      form.set('extra_claims', JSON.stringify(req.extra_claims));
    }

    const headers: Record<string, string> = {};
    if (req.tenant_code) {
      headers['X-Tenant-Code'] = req.tenant_code;
    }

    const out = (await this.http.request('POST', '/oidc/token', {
      form,
      headers,
    })) as UiamTokenExchangeResult;
    if (!out?.access_token) {
      throw newIamError(502, 'uiam: Token Exchange 响应缺少 access_token');
    }
    return out;
  }

  /** 外锚定执行令牌换取（如 workflow-runner / chat-session，支持可选 targetAgentUuid）。 */
  async exchangeForExternalExecution(
    input: UiamExternalExecutionExchangeInput,
  ): Promise<UiamTokenExchangeResult> {
    return this.exchange({
      principal_type: input.principalType,
      principal_id: input.principalId,
      tenant_id: input.tenantId,
      user_id: input.userId,
      scope: input.scope,
      audience: input.audience,
      resource: input.resource,
      target_agent_uuid: input.targetAgentUuid,
      extra_claims: input.extraClaims,
      tenant_code: input.tenantCode,
    });
  }

  /** 托管型 Agent 人类委派换票（On-Behalf-Of + target_agent_uuid）。 */
  async exchangeDelegatedForAgent(
    input: UiamDelegatedAgentExchangeInput,
  ): Promise<UiamTokenExchangeResult> {
    return this.exchange({
      subject_token: input.subjectToken,
      subject_token_type: ACCESS_TOKEN_TYPE,
      target_agent_uuid: input.targetAgentUuid,
      scope: input.scope,
      audience: input.audience,
      resource: input.resource,
      tenant_code: input.tenantCode,
    });
  }
}

/**
 * 远端身份服务 Agent 治理与 Broker 统一客户端。
 */
export class UiamAgentClient {
  private readonly http: UiamHttp;
  private readonly s2s: S2STokenManager;

  constructor(configOrHttp: UiamConfig | NormalizedUiamConfig | UiamHttp, fetchImpl?: typeof fetch) {
    if (configOrHttp instanceof UiamHttp) {
      this.http = configOrHttp;
    } else {
      this.http = new UiamHttp(normalizeUiamConfig(configOrHttp), fetchImpl);
    }
    this.s2s = new S2STokenManager(this.http);
  }

  private async resolveBearer(opts?: UiamAgentCallOptions): Promise<string> {
    return opts?.bearer ?? (await this.s2s.token());
  }

  private buildHeaders(opts?: UiamAgentCallOptions): Record<string, string> | undefined {
    if (!opts?.tenantCode && !opts?.headers) {
      return undefined;
    }
    return {
      ...(opts.headers ?? {}),
      ...(opts.tenantCode ? { 'X-Tenant-Code': opts.tenantCode } : {}),
    };
  }

  /** Programmatic PDP 工具调用前统一裁决（远端统一裁决端点）。 */
  async decideProgrammatic(
    req: ProgrammaticDecisionRequest,
    opts?: UiamAgentCallOptions,
  ): Promise<ProgrammaticDecisionResponse> {
    const bearer = await this.resolveBearer(opts);
    return (await this.http.request('POST', '/v1/authz/decisions', {
      json: req,
      bearer,
      headers: this.buildHeaders(opts),
    })) as ProgrammaticDecisionResponse;
  }

  /** 幂等登记/更新托管型数字员工（远端 Broker 登记端点）。 */
  async upsertHostedAgent(
    externalAgentId: string,
    req: BrokerAgentUpsertRequest,
    opts?: UiamAgentCallOptions,
  ): Promise<BrokerAgentResponse> {
    const bearer = await this.resolveBearer(opts);
    return (await this.http.request('PUT', `/v1/broker/agents/${encodeURIComponent(externalAgentId)}`, {
      json: req,
      bearer,
      headers: this.buildHeaders(opts),
    })) as BrokerAgentResponse;
  }

  /** 按外部 Agent ID 查询托管型数字员工（远端 Broker 查询端点）。 */
  async getHostedAgent(
    externalAgentId: string,
    opts?: UiamAgentCallOptions,
  ): Promise<BrokerAgentResponse> {
    const bearer = await this.resolveBearer(opts);
    return (await this.http.request('GET', `/v1/broker/agents/${encodeURIComponent(externalAgentId)}`, {
      bearer,
      headers: this.buildHeaders(opts),
    })) as BrokerAgentResponse;
  }

  /** 退役托管型数字员工（远端 Broker 退役端点）。 */
  async retireHostedAgent(
    externalAgentId: string,
    opts?: UiamAgentCallOptions,
  ): Promise<BrokerAgentRetireResponse> {
    const bearer = await this.resolveBearer(opts);
    return (await this.http.request(
      'POST',
      `/v1/broker/agents/${encodeURIComponent(externalAgentId)}/retire`,
      {
        bearer,
        headers: this.buildHeaders(opts),
      },
    )) as BrokerAgentRetireResponse;
  }

  /** 凭审批回调 mandate_exchange_code 原子换取一次性 mandate_token（远端 mandate 兑换端点）。 */
  async exchangeMandateCode(
    code: string,
    opts?: UiamAgentCallOptions,
  ): Promise<BrokerMandateExchangeResponse> {
    const bearer = await this.resolveBearer(opts);
    return (await this.http.request('POST', '/v1/broker/mandates/exchange', {
      json: { code },
      bearer,
      headers: this.buildHeaders(opts),
    })) as BrokerMandateExchangeResponse;
  }

  /** Outbound Token Vault 申请第三方连接器 OAuth Token（远端出站授权端点）。 */
  async authorizeOutbound(
    req: OutboundAuthorizeRequest,
    opts?: UiamAgentCallOptions,
  ): Promise<OutboundAuthorizeResponse> {
    const bearer = await this.resolveBearer(opts);
    return (await this.http.request('POST', '/v1/agents/outbound/authorize', {
      json: req,
      bearer,
      headers: this.buildHeaders(opts),
    })) as OutboundAuthorizeResponse;
  }

  /** RAG 检索前权限过滤条件生成（远端检索前过滤端点）。 */
  async ragSearchFilter(
    req: RagSearchFilterRequest,
    opts?: UiamAgentCallOptions,
  ): Promise<RagSearchFilterResponse> {
    const bearer = await this.resolveBearer(opts);
    return (await this.http.request('POST', '/v1/authz/rag/search-filter', {
      json: req,
      bearer,
      headers: this.buildHeaders(opts),
    })) as RagSearchFilterResponse;
  }

  /** RAG 检索后候选文档逐条过滤（远端检索后过滤端点）。 */
  async ragFilterDocuments(
    req: RagFilterDocumentsRequest,
    opts?: UiamAgentCallOptions,
  ): Promise<RagFilterDocumentsResponse> {
    const bearer = await this.resolveBearer(opts);
    return (await this.http.request('POST', '/v1/authz/rag/filter-documents', {
      json: req,
      bearer,
      headers: this.buildHeaders(opts),
    })) as RagFilterDocumentsResponse;
  }

  /** 签发短命 Sub-Agent 委托子令牌（远端子令牌签发端点）。 */
  async issueSubAgentToken(
    req: SubAgentTokenIssueRequest,
    opts?: UiamAgentCallOptions,
  ): Promise<SubAgentTokenIssueResponse> {
    const bearer = await this.resolveBearer(opts);
    return (await this.http.request('POST', '/v1/agents/sub-tokens', {
      json: req,
      bearer,
      headers: this.buildHeaders(opts),
    })) as SubAgentTokenIssueResponse;
  }

  /** 安全内省 Sub-Agent 子令牌（Body 传参防 URL 泄密）。 */
  async introspectSubAgentToken(
    subToken: string,
    opts?: UiamAgentCallOptions,
  ): Promise<SubAgentTokenIntrospectResponse> {
    const bearer = await this.resolveBearer(opts);
    return (await this.http.request('POST', '/v1/agents/sub-tokens/introspect', {
      json: { sub_token: subToken },
      bearer,
      headers: this.buildHeaders(opts),
    })) as SubAgentTokenIntrospectResponse;
  }

  /** 级联吊销 Sub-Agent 任务树（远端级联吊销端点）。 */
  async revokeSubAgentTask(
    taskId: string,
    opts?: UiamAgentCallOptions,
  ): Promise<Record<string, unknown>> {
    const bearer = await this.resolveBearer(opts);
    return (await this.http.request(
      'DELETE',
      `/v1/agents/sub-tokens/tasks/${encodeURIComponent(taskId)}`,
      {
        bearer,
        headers: this.buildHeaders(opts),
      },
    )) as Record<string, unknown>;
  }
}

export type UiamWebhookEventType =
  | 'user.disabled'
  | 'user.deleted'
  | 'agent.suspended'
  | 'agent.orphaned'
  | 'agent.retired'
  | 'agent.autonomy-downgraded'
  | 'agent.approval.decided'
  | string;

export interface UiamLifecycleWebhookEvent {
  event: UiamWebhookEventType;
  tenant_id?: string | number;
  tenant_code?: string;
  timestamp?: string;
  data: Record<string, unknown>;
  /** 可选内嵌 CAEP SET JWT（RS256）。 */
  caep_set_jwt?: string;
}

export interface UiamCaepVerifierOptions {
  /** 可选 JWKS URL，用于校验 CAEP Security Event Token (RS256 SET JWT)。 */
  jwksUrl?: string;
  issuer?: string;
  audience?: string;
}

/**
 * 远端 Webhook 原始字节 HMAC-SHA256 与 CAEP Security Event Token (RS256) 验签器。
 */
export class UiamCaepVerifier {
  private readonly getKey?: ReturnType<typeof createRemoteJWKSet>;
  private readonly issuer?: string;
  private readonly audience?: string;

  constructor(opts: UiamCaepVerifierOptions = {}) {
    if (opts.jwksUrl) {
      this.getKey = createRemoteJWKSet(new URL(opts.jwksUrl));
    }
    this.issuer = opts.issuer;
    this.audience = opts.audience;
  }

  /**
   * 基于原始请求体字节做常量时间 HMAC-SHA256 验签。
   * 兼容 `sha256=<hex>` 与纯 `<hex>` 两种签名头格式。
   */
  verifyWebhookSignature(
    rawBody: string | Buffer,
    signatureHeader: string | undefined,
    secret: string,
  ): boolean {
    if (!signatureHeader || !secret) {
      return false;
    }
    const normalized = signatureHeader.trim().replace(/^sha256=/i, '');
    if (!/^[0-9a-f]{64}$/i.test(normalized)) {
      return false;
    }
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    const actualBuf = Buffer.from(normalized.toLowerCase(), 'hex');
    const expectedBuf = Buffer.from(expected, 'hex');
    if (actualBuf.length !== expectedBuf.length) {
      return false;
    }
    return timingSafeEqual(actualBuf, expectedBuf);
  }

  /** 校验 CAEP SET JWT（RS256 + JWKS），返回解码后的 SET 载荷。 */
  async verifyCaepSetJwt(setJwt: string): Promise<Record<string, unknown>> {
    if (!this.getKey) {
      throw newIamError(501, 'uiam: 未配置 jwksUrl，无法验签 CAEP SET JWT');
    }
    try {
      const { payload } = await jwtVerify(setJwt, this.getKey, {
        algorithms: ['RS256'],
        clockTolerance: 60,
        ...(this.issuer ? { issuer: this.issuer } : {}),
        ...(this.audience ? { audience: this.audience } : {}),
      });
      return payload as Record<string, unknown>;
    } catch (err) {
      const msg = (err as Error).message.slice(0, 120);
      throw newIamError(401, `uiam: CAEP SET JWT 验签失败：${msg}`);
    }
  }

  /** 解析并标准化远端 Webhook 事件信封（兼容 `event`/`type` 与扁平/嵌套 `data`）。 */
  parseWebhookEvent(rawBody: string | Buffer): UiamLifecycleWebhookEvent {
    let parsed: Record<string, unknown>;
    try {
      const text = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw newIamError(400, 'uiam: Webhook 请求体不是合法 JSON');
    }
    const event =
      (typeof parsed['event'] === 'string' && parsed['event']) ||
      (typeof parsed['event_type'] === 'string' && parsed['event_type']) ||
      (typeof parsed['type'] === 'string' && parsed['type']) ||
      '';
    if (!event) {
      throw newIamError(400, 'uiam: Webhook 请求体缺少 event 字段');
    }
    const rawData = parsed['data'];
    const data: Record<string, unknown> =
      rawData && typeof rawData === 'object' && !Array.isArray(rawData)
        ? (rawData as Record<string, unknown>)
        : { ...parsed };
    const caepSetJwt =
      typeof parsed['caep_set_jwt'] === 'string'
        ? parsed['caep_set_jwt']
        : typeof data['caep_set_jwt'] === 'string'
          ? data['caep_set_jwt']
          : undefined;
    return {
      event,
      tenant_id:
        typeof parsed['tenant_id'] === 'string' || typeof parsed['tenant_id'] === 'number'
          ? parsed['tenant_id']
          : undefined,
      tenant_code: typeof parsed['tenant_code'] === 'string' ? parsed['tenant_code'] : undefined,
      timestamp: typeof parsed['timestamp'] === 'string' ? parsed['timestamp'] : undefined,
      data,
      caep_set_jwt: caepSetJwt,
    };
  }
}
