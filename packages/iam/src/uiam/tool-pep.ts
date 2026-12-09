/**
 * Tool PEP 双模抽象层。
 *
 * Kotlin `tech.zhenbei.unilibs.iam.tool` 包的 TS 同构镜像：
 *   - camelCase neutral VO（字段同名去下划线）：ToolPrincipal（14 字段，含 ruling
 *     增补的 callerJti / callerApiKeyUuid）/ ToolDecisionRequest / ToolDecisionResult /
 *     DataScopeObligation / ToolObligations / ToolAccessResult（TS 判别联合表达 sealed）；
 *   - 义务执行器 applyObligations = applyMaxRows(applyMaskFields(...))（顺序钉死：先
 *     mask 后 truncate），行为由跨语言向量表 V1–V14 钉死（两语言同表驱动、逐字节同构；
 *     执行器返回新结构、绝不改入参）；
 *   - RFC 9728 发现 helper：受保护资源元数据 + 401 Bearer 质询头；
 *   - 三端口适配接口（access / policy / manifestPublisher）与 local/uiam 双模引擎门面。
 *
 * wire 复用纪律：ProgrammaticDecisionResponse / ProgrammaticRemediation /
 * ToolProviderManifest(SyncResult) / decideProgrammatic（agent.ts UiamAgentClient）
 * 全部复用 agent.ts / client.ts 既有同名 wire 类型，不另造镜像。
 */

import type {
  ProgrammaticDecisionContext,
  ProgrammaticDecisionRequest,
  ProgrammaticDecisionResponse,
  ProgrammaticRemediation,
  UiamAgentClient,
} from './agent.ts';
import type { ToolProviderManifest, ToolProviderManifestSyncResult } from './client.ts';

import { newIamError } from '../api/errors.ts';

/** 工具调用主体词表（自然人 / 受托 agent / 自主 agent / 纯机器）。 */
export type ToolCallerType = 'HUMAN' | 'AGENT_DELEGATED' | 'AGENT_AUTONOMOUS' | 'MACHINE';

/** 数据范围词表（对位 Kotlin `DataScope` 枚举 code；wire `data_scope.type` 小写）。 */
export type DataScope = 'all' | 'dept_and_sub' | 'dept' | 'self' | 'custom';

/** PDP 五态裁决词表（仅 ALLOW 放行，其余四态立即阻断）。 */
export type ToolDecisionOutcome = 'ALLOW' | 'DENY' | 'APPROVAL_REQUIRED' | 'CONSENT_REQUIRED' | 'BUDGET_EXCEEDED';

/**
 * 标准化工具调用主体（对位 Kotlin ToolPrincipal 的 14 字段镜像——
 * 基础 12 字段 + 增补的 callerJti / callerApiKeyUuid 两可空字段）。
 *
 * 不触碰 AuthenticationContext 的 humanRef XOR machinePrincipal 不变量——本对象只是
 * PEP 管线的判权入参快照。红线：credentialFingerprint 只允许哈希指纹，
 * 任何明文凭据禁止进入本对象与全链路日志。
 */
export interface ToolPrincipal {
  /** 绑定租户（token.tenant_code 钉扎后的权威值）。 */
  tenantCode: string;
  membershipUuid: string | null;
  identityUuid: string | null;
  agentUuid: string | null;
  callerType: ToolCallerType;
  delegationMode: string | null;
  autonomyLevel: string | null;
  callerClientId: string | null;
  clientTrustLevel: string | null;
  entryChannel: string | null;
  /** 凭据哈希指纹（红线：只允许 SHA-256 摘要形态）。 */
  credentialFingerprint: string | null;
  /** act 委托链 JSON 快照（经 uiam 适配器透传为 wire caller_act_chain）。 */
  actChainJson: string | null;
  /** 调用方 JWT jti（PDP 对 token:blacklist:{jti} 做实时吊销核验）。 */
  callerJti: string | null;
  /** 调用方 PAT uuid（PDP 按受限 PAT role_scope 裁切角色）。 */
  callerApiKeyUuid: string | null;
}

/** `data_scope` 义务的标准形态（对位 Kotlin DataScopeObligation；orgUuids 防御拷贝语义）。 */
export interface DataScopeObligation {
  scope: DataScope;
  subjectMembershipUuid: string | null;
  subjectIdentityUuid: string | null;
  /** 仅 DEPT / DEPT_AND_SUB / CUSTOM 保留；ALL / SELF 与 SELF 兜底路径一律丢弃。 */
  orgUuids: string[];
}

/** 标准化 obligations 执行义务（data_scope 数据边界 + mask_fields 值掩码 + max_rows 行数上限）。 */
export interface ToolObligations {
  dataScope: DataScopeObligation;
  maskFields: string[];
  maxRows: number | null;
}

/** PDP 判权请求快照（10 字段，对位 Kotlin 同名 VO）。 */
export interface ToolDecisionRequest {
  toolName: string;
  requiredPermission: string | null;
  riskLevel: string | null;
  category: string | null;
  actionArgs: Record<string, unknown> | null;
  resourceType: string | null;
  resourceUuid: string | null;
  mandateToken: string | null;
  bizRef: string | null;
  callId: string | null;
}

/** 阻断态补救指引（wire 键名沿用远端出站授权响应的 snake_case；
 *  TS 侧直接复用 agent.ts 的 ProgrammaticRemediation wire 类型，不另造镜像）。 */
export type ToolRemediation = ProgrammaticRemediation;

/** PDP 裁决结果（8 字段，对位 Kotlin 同名 VO）。 */
export interface ToolDecisionResult {
  decisionId: string;
  allowed: boolean;
  outcome: ToolDecisionOutcome;
  reasonCode: string | null;
  reasonMessage: string | null;
  effectiveAutonomyLevel: string | null;
  obligations: ToolObligations;
  remediation: ToolRemediation | null;
}

/** 访问验真结果（对位 Kotlin sealed ToolAccessResult 的 TS 判别联合）。
 *  Denied 语义：401 必带 wwwAuthenticateChallenge，403（tenant_mismatch
 *  等）可为 null；errorCode 词表 = invalid_token / invalid_token_audience / tenant_mismatch /
 *  token_revoked。 */
export type ToolAccessResult =
  | { allowed: true; principal: ToolPrincipal }
  | { allowed: false; status: number; errorCode: string; wwwAuthenticateChallenge: string | null };

// ---------------------------------------------------------------------------
// 义务执行器（对位 Kotlin ToolObligationEnforcer；V1–V14 向量同表同值）
// ---------------------------------------------------------------------------

/** 统一值掩码。 */
export const MASK_VALUE = '***';

/** 标准集合包装键集合（精确小写匹配；max_rows 截断面）。 */
export const COLLECTION_KEYS: ReadonlySet<string> = new Set(['items', 'data', 'rows', 'list', 'records']);

/** 截断标记键（写入「持有被截断数组的包装对象」，不写根——除非根就是包装对象）。 */
export const KEY_TRUNCATED = '_truncated';

/** 截断行数上限标记键（与 KEY_TRUNCATED 成对写入）。 */
export const KEY_TRUNCATED_MAX_ROWS = '_truncated_max_rows';

/** 标准键检查最大深度（根对象为第 0 层；「深度 ≤ 2」——门禁作用在「持有标准键
 * 的 map」自身的深度上）。 */
export const MAX_CHECK_DEPTH = 2;

function isPlainObject(node: unknown): node is Record<string, unknown> {
  return typeof node === 'object' && node !== null && !Array.isArray(node);
}

/** mask_fields 键名匹配：大小写不敏感精确命中（禁止前缀/包含）。 */
function isMaskedKey(key: string, maskFields: string[]): boolean {
  const lower = key.toLowerCase();
  return maskFields.some((field) => field.toLowerCase() === lower);
}

/**
 * `mask_fields` 值掩码（V1–V4；递归纯函数，返回新结构）：递归全树；键命中判定 =
 * 大小写不敏感精确命中；命中键的非 null 值整体替换为 "***"（对象/数组也整体替换、
 * 不递归其内）；null 非非空标量（String/Number/Boolean 且非 null）→ 原样保留；
 * 键名原样保留（仅掩值，维持强类型消费方 Schema 稳定）。无命中也返回全新结构
 * （克隆全树），绝不改入参。
 */
export function applyMaskFields(node: unknown, maskFields: string[]): unknown {
  return maskNode(node, maskFields);
}

function maskNode(node: unknown, maskFields: string[]): unknown {
  if (Array.isArray(node)) {
    return node.map((element) => maskNode(element, maskFields));
  }
  if (!isPlainObject(node)) {
    return node;
  }
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(node)) {
    const value = node[key];
    const hit = isMaskedKey(key, maskFields);
    out[key] = hit && value !== null && value !== undefined ? MASK_VALUE : maskNode(value, maskFields);
  }
  return out;
}

/**
 * `max_rows` 行数截断（V5–V13；递归纯函数，返回新结构）。与 Kotlin 对齐的边界规则
 * （两语言同规）：maxRows 为 null → 不限行（透传）；负数或非整数
 * （小数 / NaN / ±Infinity）→ 即刻抛错，两语言一致——禁止静默产出两语言形状不同
 * 的结果；maxRows = 0 → 合法上限，非空标准集合收敛为空并在「包装对象」上写标记、
 * 裸根数组收敛为空且无标记（无包装对象可挂）。根数组直接截断，无包装对象 →
 * 不写任何标记（V5）；根对象则统一递归克隆全树，标准集合包装键的截断检查在
 * 「持有该键的 map」深度 ≤ 2 时生效（见 truncateMap 深度计法），仅当实际截断
 * 发生时向包装对象写入 `_truncated` / `_truncated_max_rows` 标记并收敛同级分页
 * 元数据。
 */
export function applyMaxRows(node: unknown, maxRows: number | null): unknown {
  if (maxRows !== null && (!Number.isInteger(maxRows) || maxRows < 0)) {
    throw new Error(`applyMaxRows: maxRows must be a non-negative integer (got ${maxRows})`);
  }
  if (Array.isArray(node)) {
    // 根数组：直接截断，无包装对象 → 不写任何标记（V5）；元素按第 0 层计深
    const kept = maxRows !== null && node.length > maxRows ? node.slice(0, maxRows) : node;
    return truncateList(kept, maxRows, 0);
  }
  return truncateNode(node, maxRows, 0);
}

function truncateNode(node: unknown, maxRows: number | null, depth: number): unknown {
  if (isPlainObject(node)) {
    return truncateMap(node, maxRows, depth);
  }
  if (Array.isArray(node)) {
    return truncateList(node, maxRows, depth);
  }
  return node;
}

/** List 透明：元素与 List 值同深（= 持有 map 深度 + 1；根数组元素 = 第 0 层）。 */
function truncateList(list: unknown[], maxRows: number | null, depth: number): unknown[] {
  return list.map((element) => truncateNode(element, maxRows, depth));
}

/**
 * 遍历统一递归（克隆全树），只有截断发生时才写标记/收敛同级元数据；深度 ≤ 2 的
 * 门禁只作用于「标准集合包装键的截断检查」，不影响遍历与克隆本身（V8 深度 3 的
 * 子树照样克隆、只是标准键不检查）。
 *
 * <p>深度计法与门禁（与 Kotlin ToolObligationEnforcer 钉定版同文）：成员值深度 =
 * 持有 map 深度 + 1；跨 List 边界计 0（元素与 List 值同深）；标准集合包装键的
 * 截断检查在「持有该键的 map」深度 ≤ MAX_CHECK_DEPTH 时生效。
 */
function truncateMap(node: Record<string, unknown>, maxRows: number | null, depth: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  let truncated = false;
  for (const key of Object.keys(node)) {
    const value = node[key];
    if (maxRows !== null && depth <= MAX_CHECK_DEPTH && COLLECTION_KEYS.has(key) && Array.isArray(value)) {
      if (value.length > maxRows) {
        truncated = true;
        out[key] = truncateList(value.slice(0, maxRows), maxRows, depth + 1);
      } else {
        // 长度未超限不截断（V10）：不写标记、不碰同级元数据
        out[key] = truncateList(value, maxRows, depth + 1);
      }
    } else {
      out[key] = truncateNode(value, maxRows, depth + 1);
    }
  }
  if (truncated) {
    out[KEY_TRUNCATED] = true;
    out[KEY_TRUNCATED_MAX_ROWS] = maxRows;
    convergeSiblings(out);
  }
  return out;
}

/**
 * 截断发生时的同级元数据收敛（只作用于持有被截断数组的包装对象自身）：
 * 布尔型 `has_more` → false（非布尔原样，V13）；含 `page` 与 `pages` 的
 * `pagination` → `pages = page`（V7；无 page/pages 整体不动，V11）。
 * 入参 out 是本执行器新建的 map（其 `pagination` 值亦为 truncateNode 新建副本），
 * 改写安全；标记键天然覆盖同名旧键。
 */
function convergeSiblings(out: Record<string, unknown>): void {
  if (typeof out['has_more'] === 'boolean') {
    out['has_more'] = false;
  }
  const pagination = out['pagination'];
  if (isPlainObject(pagination) && 'page' in pagination && 'pages' in pagination) {
    out['pagination'] = { ...pagination, pages: pagination['page'] };
  }
}

/**
 * 组合入口：先 mask 后 truncate（顺序钉死，不可调换——`_truncated*` 标记在 mask
 * 之后写入，永不被 mask，见 V12）。obligations 为 null → 双义务缺省（空 mask +
 * 不限行）→ 结构相等透传（全新结构），不抛异常。
 */
export function applyObligations(node: unknown, obligations: ToolObligations | null): unknown {
  return applyMaxRows(applyMaskFields(node, obligations?.maskFields ?? []), obligations?.maxRows ?? null);
}

// ---------------------------------------------------------------------------
// wire obligations → neutral VO（对位 Kotlin ToolObligations.fromWire / strictest）
// ---------------------------------------------------------------------------

/** 最严兜底：SELF 数据范围 + 空掩码集 + 不限行（PDP 响应缺失/不可解析时不得自选更宽口径）。 */
function strictestObligations(): ToolObligations {
  return {
    dataScope: { scope: 'self', subjectMembershipUuid: null, subjectIdentityUuid: null, orgUuids: [] },
    maskFields: [],
    maxRows: null,
  };
}

/** `data_scope.type` 双端精准映射（映射表逐字映射，禁止裸查表）：
 *  坑点——远端侧 wire 值是 `dept_only`，本仓词表是 `dept`，必须显式映射；
 *  null / 空白 / 未知（含大写形态与非法 wire 值 `dept`）一律 fail-closed 兜底 SELF。 */
function dataScopeFromWire(type: string | null): DataScope {
  switch (type) {
    case 'all':
      return 'all';
    case 'dept_and_sub':
      return 'dept_and_sub';
    case 'dept_only':
      return 'dept';
    case 'custom':
      return 'custom';
    // 'self'、null、未知、大小写不符 → 缺省最严兜底
    default:
      return 'self';
  }
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function stringSetOf(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return [...new Set(value.filter((item): item is string => typeof item === 'string'))];
}

/**
 * `max_rows` wire 边界（两语言同规）：仅接受 0..2147483647 的整数——
 * 0 是合法上限、照常下发（maxRows = 0）；负数 / 小数 / NaN / 非数值（含字符串）/
 * 超出 Int32 上限一律视为未下发 → null。
 */
function maxRowsFromWire(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 2147483647) {
    return null;
  }
  return value;
}

/**
 * wire obligations map → ToolObligations（JSON 形状，键 snake_case；与 Kotlin
 * ToolObligations.fromWire 同规则）：<br>
 * - 优先级钉定：`mask_fields` 在场且非数组 → fail-loud 抛 IamError(502，
 *   上游 wire 契约破坏)——该检查先于 `data_scope` 短路执行，即使 data_scope 同场
 *   畸形/缺失也先抛 mask_fields：静默降级为「不掩码」等于放大数据泄漏面，绝不允许；
 * - map 为 null / 缺 `data_scope` 键（或非对象）→ strictest() 兜底（mask_fields /
 *   max_rows 一并不采纳）；<br>
 * - `mask_fields` 缺失 / null → 空集；数组内非字符串项过滤；<br>
 * - `max_rows` 见 maxRowsFromWire（0..2147483647 整数，0 合法）；ALL/SELF 语义下
 *   丢弃 org_uuids。
 */
export function obligationsFromWire(map: Record<string, unknown> | null | undefined): ToolObligations {
  if (map === null || map === undefined) {
    return strictestObligations();
  }
  // 畸形 mask_fields 直接抛（先于 data_scope 短路的优先级钉定）
  const maskFieldsWire = map['mask_fields'];
  if (maskFieldsWire !== null && maskFieldsWire !== undefined && !Array.isArray(maskFieldsWire)) {
    throw newIamError(502, `obligationsFromWire: mask_fields must be an array (got ${typeof maskFieldsWire})`);
  }
  const dataScopeWire = map['data_scope'];
  if (!isPlainObject(dataScopeWire)) {
    return strictestObligations();
  }
  const scope = dataScopeFromWire(stringOrNull(dataScopeWire['type']));
  const constrained = scope !== 'all' && scope !== 'self';
  return {
    dataScope: {
      scope,
      subjectMembershipUuid: stringOrNull(dataScopeWire['subject_membership_uuid']),
      subjectIdentityUuid: stringOrNull(dataScopeWire['subject_identity_uuid']),
      orgUuids: constrained ? stringSetOf(dataScopeWire['org_uuids']) : [],
    },
    maskFields: stringSetOf(maskFieldsWire),
    maxRows: maxRowsFromWire(map['max_rows']),
  };
}

// ---------------------------------------------------------------------------
// RFC 9728 发现 helper
// ---------------------------------------------------------------------------

/**
 * 受保护资源元数据（`GET /.well-known/oauth-protected-resource` 响应体，
 * 免鉴权公开）。wire snake_case 六键；`bearer_methods_supported` 钉 `['header']`；
 * `uiam_utis_version` 缺省 `"1.0"`。`scopesSupported` 缺省时键省略（RFC 9728 可选项）。
 */
export function protectedResourceMetadata(input: {
  resource: string;
  authorizationServers: string[];
  scopesSupported?: string[];
  providerCode: string;
  utisVersion?: string;
}): Record<string, unknown> {
  const out: Record<string, unknown> = {
    resource: input.resource,
    authorization_servers: [...input.authorizationServers],
  };
  if (input.scopesSupported) {
    out['scopes_supported'] = [...input.scopesSupported];
  }
  out['bearer_methods_supported'] = ['header'];
  out['uiam_tool_provider_code'] = input.providerCode;
  out['uiam_utis_version'] = input.utisVersion ?? '1.0';
  return out;
}

/**
 * 401 质询头值（RFC 9728 §5.1）：供 MCP OAuth 客户端（Codex 等）
 * 零手工配置自动发现 AS 元数据并触发 OAuth 2.1 登录流。
 */
export function wwwAuthenticateChallenge(resourceMetadataUrl: string): string {
  return `Bearer realm="uiam", resource_metadata="${resourceMetadataUrl}"`;
}

// ---------------------------------------------------------------------------
// 三端口适配接口（对位 Kotlin ToolPorts，签名逐字）
// ---------------------------------------------------------------------------

/** 端口 1：凭据验真与租户/受众钉扎。宿主 fail-closed：拒绝一律返回
 *  结构化 Denied，接口方法不返回 null。 */
export interface ToolAccessAdapter {
  verify(authorizationHeader: string | null, requestPath: string): Promise<ToolAccessResult>;
}

/** 端口 2：统一分层 PDP 裁决。策略事实不可得时宿主
 *  fail-closed 渲染 503 pdp_unreachable（本层不吞网络异常）。 */
export interface ToolPolicyAdapter {
  decide(principal: ToolPrincipal, request: ToolDecisionRequest): Promise<ToolDecisionResult>;
}

/** 端口 3：工具提供方 Manifest 幂等登记。 */
export interface ToolManifestPublisherAdapter {
  publish(manifest: ToolProviderManifest): Promise<ToolProviderManifestSyncResult>;
}

// ---------------------------------------------------------------------------
// uiam 模式缺省策略适配器（decideProgrammatic → neutral VO）
// ---------------------------------------------------------------------------

/** 能裁决 Programmatic PDP 的最小客户端形状（结构化类型）：decideProgrammatic 的
 *  实际载体是 agent.ts 的 UiamAgentClient（client.ts 的
 *  UiamClient 并无该方法），UiamAgentClient 天然满足本形状，测试桩亦可直接构造。 */
export type UiamDecisionClient = Pick<UiamAgentClient, 'decideProgrammatic'>;

/** uiam wire context 超集：caller_jti / caller_api_key_uuid / caller_act_chain 为
 *  PDP 裁决透传键。agent.ts 的 ProgrammaticDecisionContext（既有契约
 *  不动），经交集类型在本文件内扩展后整体赋给 context——extra 键照常上 wire。 */
type UiamDecisionContext = ProgrammaticDecisionContext & {
  caller_jti?: string;
  caller_api_key_uuid?: string;
  caller_act_chain?: string;
};

/** 五态词表 fail-loud 映射（对位 Kotlin ToolDecisionOutcome.fromWire：精确匹配、
 *  未知即抛——宽松匹配会掩盖两端词表漂移；本 kit 终态错误一律 IamError）。 */
function toolDecisionOutcomeFromWire(code: string | null | undefined): ToolDecisionOutcome {
  switch (code) {
    case 'ALLOW':
    case 'DENY':
    case 'APPROVAL_REQUIRED':
    case 'CONSENT_REQUIRED':
    case 'BUDGET_EXCEEDED':
      return code;
    default:
      throw newIamError(502, `Unknown ToolDecisionOutcome wire code: ${String(code)}`);
  }
}

function toolDecisionResultFromWire(wire: ProgrammaticDecisionResponse): ToolDecisionResult {
  const outcome = toolDecisionOutcomeFromWire(wire.decision);
  // fail-loud：wire.allowed 必须与 outcome 同相（ALLOW ⇔ true）——自相矛盾
  // 的裁决对即上游 wire 契约破坏，绝不透传（两语言同规）；一致时 allowed 由
  // outcome 派生（与 wire.allowed 同值）。
  if (wire.allowed !== (outcome === 'ALLOW')) {
    throw newIamError(
      502,
      `toolDecisionResultFromWire: allowed=${String(wire.allowed)} inconsistent with decision ${outcome}`,
    );
  }
  return {
    decisionId: wire.decision_id ?? '',
    allowed: outcome === 'ALLOW',
    outcome,
    reasonCode: wire.reason_code ?? null,
    reasonMessage: wire.reason_message ?? null,
    effectiveAutonomyLevel: wire.effective_autonomy_level ?? null,
    obligations: obligationsFromWire(wire.obligations),
    // remediation 透传（snake_case wire 形态；本层不校验不重组）
    remediation: wire.remediation ?? null,
  };
}

/**
 * uiam 模式缺省策略适配器：内部调 `client.decideProgrammatic`（UiamAgentClient，
 * 远端统一分层 PDP 决策端点，S2S 鉴权由 client 承担）→ 映射 neutral `ToolDecisionResult`。
 *
 * 透传面：subject_membership_uuid / agent_uuid / tool{name, category,
 * risk_level} / action_args / resource{type, uuid} / mandate_token，以及 context 里
 * 的 entry_channel / caller_client_id / client_trust_level / delegation_mode /
 * biz_ref / call_id / caller_act_chain / caller_jti / caller_api_key_uuid。
 * 网络失败不吞——原样上抛，由宿主 fail-closed 渲染 503 `pdp_unreachable`
 * （不包装统一错误类型，保留原始 IamError 语义）。
 */
export function createUiamToolPolicyAdapter(client: UiamDecisionClient): ToolPolicyAdapter {
  return {
    async decide(principal: ToolPrincipal, request: ToolDecisionRequest): Promise<ToolDecisionResult> {
      const context: UiamDecisionContext = {
        ...(principal.entryChannel ? { entry_channel: principal.entryChannel } : {}),
        ...(principal.callerClientId ? { caller_client_id: principal.callerClientId } : {}),
        ...(principal.clientTrustLevel ? { client_trust_level: principal.clientTrustLevel } : {}),
        ...(principal.delegationMode ? { delegation_mode: principal.delegationMode } : {}),
        ...(request.bizRef ? { biz_ref: request.bizRef } : {}),
        ...(request.callId ? { call_id: request.callId } : {}),
        ...(principal.actChainJson ? { caller_act_chain: principal.actChainJson } : {}),
        ...(principal.callerJti ? { caller_jti: principal.callerJti } : {}),
        ...(principal.callerApiKeyUuid ? { caller_api_key_uuid: principal.callerApiKeyUuid } : {}),
      };
      const payload: ProgrammaticDecisionRequest = {
        ...(principal.agentUuid ? { agent_uuid: principal.agentUuid } : {}),
        ...(principal.membershipUuid ? { subject_membership_uuid: principal.membershipUuid } : {}),
        tool: {
          name: request.toolName,
          ...(request.category ? { category: request.category } : {}),
          ...(request.riskLevel ? { risk_level: request.riskLevel } : {}),
        },
        ...(request.actionArgs ? { action_args: request.actionArgs } : {}),
        ...(request.resourceType || request.resourceUuid
          ? {
              resource: {
                ...(request.resourceType ? { type: request.resourceType } : {}),
                ...(request.resourceUuid ? { uuid: request.resourceUuid } : {}),
              },
            }
          : {}),
        ...(request.mandateToken ? { mandate_token: request.mandateToken } : {}),
        context,
      };
      const wire = await client.decideProgrammatic(payload);
      return toolDecisionResultFromWire(wire);
    },
  };
}

// ---------------------------------------------------------------------------
// Noop Manifest Publisher + 双模引擎门面
// ---------------------------------------------------------------------------

/** 空发布器（对位 Kotlin Noop ToolManifestPublisher）：返回全零同步结果，
 *  供 local 模式 / 未启用清单同步的宿主占位。 */
export const noopToolManifestPublisher: ToolManifestPublisherAdapter = {
  async publish(): Promise<ToolProviderManifestSyncResult> {
    return {
      provider_uuid: '',
      tools_created: 0,
      tools_updated: 0,
      tools_marked_stale: 0,
      permissions_synced: 0,
      manifest_hash: '',
    };
  },
};

/** 引擎配置：mode=local 时 policy 必填（本地无内置策略引擎——宿主自备）；
 *  mode=uiam 时 policy 缺省接 createUiamToolPolicyAdapter(uiamClient)，两者皆缺则
 *  构造期 throw。端口 3（manifestPublisher）不进本配置——引擎不暴露 publish，
 *  宿主直用 publisher。 */
export interface ToolPepEngineConfig {
  mode: 'local' | 'uiam';
  access: ToolAccessAdapter;
  policy?: ToolPolicyAdapter;
  uiamClient?: UiamDecisionClient;
}

/** 双模 PEP 引擎门面：verify（步骤①）/ decide（步骤②）/ enforceObligations（步骤④
 *  mask+truncate 出口）。宿主自行串联管线并渲染拒绝/阻断错误体。 */
export interface ToolPepEngine {
  verify(authorizationHeader: string | null, requestPath: string): Promise<ToolAccessResult>;
  decide(principal: ToolPrincipal, request: ToolDecisionRequest): Promise<ToolDecisionResult>;
  enforceObligations(node: unknown, obligations: ToolObligations | null): unknown;
}

function resolveUiamPolicy(cfg: ToolPepEngineConfig): ToolPolicyAdapter {
  if (cfg.mode === 'uiam' && cfg.uiamClient) {
    return createUiamToolPolicyAdapter(cfg.uiamClient);
  }
  throw cfg.mode === 'local'
    ? newIamError(501, "uiam: createToolPepEngine mode='local' 必须显式提供 policy 适配器（本地无内置策略引擎）")
    : newIamError(501, "uiam: createToolPepEngine mode='uiam' 必须提供 policy 适配器或 uiamClient");
}

/** 构造双模引擎（缺省 policy 在构造期解析齐备，避免运行期才发现配置残缺）。 */
export function createToolPepEngine(cfg: ToolPepEngineConfig): ToolPepEngine {
  const policy = cfg.policy ?? resolveUiamPolicy(cfg);
  return {
    verify: (authorizationHeader, requestPath) => cfg.access.verify(authorizationHeader, requestPath),
    decide: (principal, request) => policy.decide(principal, request),
    enforceObligations: (node, obligations) => applyObligations(node, obligations),
  };
}
