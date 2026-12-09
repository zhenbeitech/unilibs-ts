import { describe, expect, it, vi } from 'vitest';

import { IamError } from '../api/errors.ts';
import type { ProgrammaticDecisionRequest, ProgrammaticDecisionResponse } from './agent.ts';
import type { ToolProviderManifest } from './client.ts';
import {
  applyMaskFields,
  applyMaxRows,
  applyObligations,
  COLLECTION_KEYS,
  createToolPepEngine,
  createUiamToolPolicyAdapter,
  KEY_TRUNCATED,
  KEY_TRUNCATED_MAX_ROWS,
  MASK_VALUE,
  MAX_CHECK_DEPTH,
  noopToolManifestPublisher,
  obligationsFromWire,
  protectedResourceMetadata,
  wwwAuthenticateChallenge,
  type ToolAccessAdapter,
  type ToolAccessResult,
  type ToolDecisionRequest,
  type ToolDecisionResult,
  type ToolObligations,
  type ToolPrincipal,
  type UiamDecisionClient,
} from './tool-pep.ts';

/** 向量表条目（conformance-vectors.md V1–V14；与 Kotlin ToolObligationEnforcerTest 同表同值）。 */
interface Vector {
  id: string;
  input: unknown;
  maskFields: string[];
  maxRows: number | null;
  expected: unknown;
}

/** 向量表默认：maskFields = ["phone","mobile"]、maxRows = 2（向量另行注明处覆盖）。 */
const DEFAULT_MASK = ['phone', 'mobile'];

const VECTORS: Vector[] = [
  {
    id: 'V1',
    input: { user: { Phone: '13800000000', name: 'alice', tags: ['a'] }, MOBILE: 12345 },
    maskFields: DEFAULT_MASK,
    maxRows: 2,
    expected: { user: { Phone: '***', name: 'alice', tags: ['a'] }, MOBILE: '***' },
  },
  {
    id: 'V2',
    input: { phone: { hidden: 1 }, mobile: [1, 2], keep: 3 },
    maskFields: DEFAULT_MASK,
    maxRows: 2,
    expected: { phone: '***', mobile: '***', keep: 3 },
  },
  {
    id: 'V3',
    input: { phone: null, mobile: false },
    maskFields: DEFAULT_MASK,
    maxRows: 2,
    expected: { phone: null, mobile: '***' },
  },
  {
    id: 'V4',
    input: { items: [{ phone: '1', n: 'a' }, { data: 'x', phone: '2' }] },
    maskFields: DEFAULT_MASK,
    maxRows: 2,
    expected: { items: [{ phone: '***', n: 'a' }, { data: 'x', phone: '***' }] },
  },
  {
    id: 'V5',
    input: [1, 2, 3, 4, 5],
    maskFields: [],
    maxRows: 2,
    expected: [1, 2],
  },
  {
    id: 'V6',
    input: { items: [1, 2, 3], total: 3, has_more: true },
    maskFields: [],
    maxRows: 2,
    expected: { items: [1, 2], total: 3, has_more: false, _truncated: true, _truncated_max_rows: 2 },
  },
  {
    id: 'V7',
    input: { result: { list: [{ k: 1 }, { k: 2 }, { k: 3 }], pagination: { page: 1, pages: 2, total: 3 } } },
    maskFields: [],
    maxRows: 2,
    // 向量表 V7 行 prose「list→1 条」与同行 maxRows=2、标记 _truncated_max_rows=2
    // 及 V6/V11/V12/V13 的字面 JSON（[1,2,3]→[1,2]）互斥，属笔误；以
    // 「JSON 字面量胜出」为准：截断保留 maxRows 条（与 Kotlin ToolObligationEnforcerTest
    // V7 同值——保留 2 条）。
    expected: {
      result: { list: [{ k: 1 }, { k: 2 }], pagination: { page: 1, pages: 1, total: 3 }, _truncated: true, _truncated_max_rows: 2 },
    },
  },
  {
    id: 'V8',
    input: { a: { b: { c: { items: [1, 2, 3] } } } },
    maskFields: [],
    maxRows: 2,
    expected: { a: { b: { c: { items: [1, 2, 3] } } } },
  },
  {
    id: 'V9',
    input: { entries: [1, 2, 3], note: 'items' },
    maskFields: [],
    maxRows: 2,
    expected: { entries: [1, 2, 3], note: 'items' },
  },
  {
    id: 'V10',
    input: { items: [1, 2] },
    maskFields: [],
    maxRows: 2,
    expected: { items: [1, 2] },
  },
  {
    id: 'V11',
    input: { data: [1, 2, 3], pagination: { total: 3 } },
    maskFields: [],
    maxRows: 2,
    expected: { data: [1, 2], pagination: { total: 3 }, _truncated: true, _truncated_max_rows: 2 },
  },
  {
    id: 'V12',
    input: { records: [{ phone: 'p1' }, { phone: 'p2' }, { phone: 'p3' }] },
    maskFields: ['phone'],
    maxRows: 2,
    expected: { records: [{ phone: '***' }, { phone: '***' }], _truncated: true, _truncated_max_rows: 2 },
  },
  {
    id: 'V13',
    input: { items: [1, 2, 3], has_more: 'yes' },
    maskFields: [],
    maxRows: 2,
    expected: { items: [1, 2], has_more: 'yes', _truncated: true, _truncated_max_rows: 2 },
  },
];

function obligationsOf(v: Pick<Vector, 'maskFields' | 'maxRows'>): ToolObligations {
  return {
    dataScope: { scope: 'self', subjectMembershipUuid: null, subjectIdentityUuid: null, orgUuids: [] },
    maskFields: v.maskFields,
    maxRows: v.maxRows,
  };
}

const PRINCIPAL: ToolPrincipal = {
  tenantCode: 'acme',
  membershipUuid: 'm-1',
  identityUuid: null,
  agentUuid: 'ag-1',
  callerType: 'AGENT_DELEGATED',
  delegationMode: 'delegated',
  autonomyLevel: 'L1_SUPERVISED',
  callerClientId: 'codex',
  clientTrustLevel: 'VERIFIED_S2S',
  entryChannel: 'api_pat',
  credentialFingerprint: 'sha256:abc',
  actChainJson: '[{"agent":"ag-1"}]',
  callerJti: 'jti-1',
  callerApiKeyUuid: 'key-9',
};

const REQUEST: ToolDecisionRequest = {
  toolName: 'lead.list',
  requiredPermission: 'lead:read',
  riskLevel: 'read',
  category: 'connector',
  actionArgs: { q: 'x' },
  resourceType: 'lead',
  resourceUuid: null,
  mandateToken: 'mt-1',
  bizRef: 'biz-1',
  callId: 'call-1',
};

const ALLOW_RESPONSE: ProgrammaticDecisionResponse = {
  decision_id: 'dec-1',
  allowed: true,
  decision: 'ALLOW',
  reason_code: null,
  reason_message: null,
  effective_autonomy_level: 'L2_BOUNDED',
  obligations: {
    data_scope: {
      type: 'dept_and_sub',
      subject_membership_uuid: 'm-1',
      subject_identity_uuid: 'id-1',
      org_uuids: ['org-1', 'org-2'],
    },
    mask_fields: ['phone', 'id_card'],
    max_rows: 50,
  },
  remediation: null,
  evaluated_layers: ['rbac'],
};

const BLOCKED_RESPONSE: ProgrammaticDecisionResponse = {
  decision_id: 'dec-2',
  allowed: false,
  decision: 'APPROVAL_REQUIRED',
  reason_code: 'HITL_APPROVAL_REQUIRED',
  reason_message: '需要主管审批',
  effective_autonomy_level: null,
  obligations: null,
  remediation: { type: 'APPROVAL_REQUIRED', approval_id: 'apr-1', approval_url: 'https://iam/approvals/apr-1' },
  evaluated_layers: ['rbac', 'hitl'],
};

/** 本地模式宿主自备策略引擎的最小桩（构造期校验用）。 */
const ALLOW_RESULT: ToolDecisionResult = {
  decisionId: 'dec-0',
  allowed: true,
  outcome: 'ALLOW',
  reasonCode: null,
  reasonMessage: null,
  effectiveAutonomyLevel: null,
  obligations: obligationsFromWire(null),
  remediation: null,
};

function fakeUiamClient(decideProgrammatic: UiamDecisionClient['decideProgrammatic']): UiamDecisionClient {
  return { decideProgrammatic };
}

describe('ToolObligationEnforcer 同构向量（V1–V14，与 Kotlin 同表同值）', () => {
  for (const v of VECTORS) {
    it(`${v.id} applies mask then truncate with pristine input`, () => {
      const snapshot = structuredClone(v.input);
      const out = applyObligations(v.input, obligationsOf(v));
      expect(out).toEqual(v.expected);
      // 全新结构（对位 Kotlin isNotSameAs：容器输入绝不返回入参引用）
      expect(out).not.toBe(v.input);
      // 防变异：执行器返回新结构，绝不改入参
      expect(v.input).toEqual(snapshot);
    });
  }

  it('V14 no-ops with empty maskFields and null maxRows (fresh structure, never the input)', () => {
    for (const v of VECTORS) {
      const snapshot = structuredClone(v.input);
      const out = applyObligations(v.input, obligationsOf({ maskFields: [], maxRows: null }));
      expect(out).toEqual(v.input);
      expect(out).not.toBe(v.input);
      expect(applyObligations(v.input, null)).toEqual(v.input);
      expect(v.input).toEqual(snapshot);
    }
  });

  it('enforcer constants mirror the kotlin companion', () => {
    expect(MASK_VALUE).toBe('***');
    expect([...COLLECTION_KEYS].sort()).toEqual(['data', 'items', 'list', 'records', 'rows']);
    expect(KEY_TRUNCATED).toBe('_truncated');
    expect(KEY_TRUNCATED_MAX_ROWS).toBe('_truncated_max_rows');
    expect(MAX_CHECK_DEPTH).toBe(2);
  });

  it('applyMaskFields masks case-insensitively and recurses arrays (V1 standalone)', () => {
    const input = VECTORS[0]!.input;
    const snapshot = structuredClone(input);
    const out = applyMaskFields(input, DEFAULT_MASK);
    expect(out).toEqual(VECTORS[0]!.expected);
    expect(out).not.toBe(input);
    expect(input).toEqual(snapshot);
  });

  it('applyMaxRows truncates bare root arrays without markers (V5) and writes wrapper markers (V6)', () => {
    expect(applyMaxRows(VECTORS[4]!.input, 2)).toEqual([1, 2]);
    expect(applyMaxRows(VECTORS[4]!.input, null)).toEqual([1, 2, 3, 4, 5]);
    expect(applyMaxRows(VECTORS[5]!.input, 2)).toEqual(VECTORS[5]!.expected);
  });

  it('applyMaxRows with null maxRows is transparent but still returns a fresh structure', () => {
    const input = VECTORS[5]!.input;
    const snapshot = structuredClone(input);
    const out = applyMaxRows(input, null);
    expect(out).toEqual(input);
    expect(out).not.toBe(input);
    expect(input).toEqual(snapshot);
  });

  // 深度边界钉定（与钉定版 Kotlin ToolObligationEnforcer 同规——
  // 成员值深度 = 持有 map 深度 + 1；跨 List 边界计 0（元素与 List 值同深）；
  // 标准键截断检查在「持有该键的 map」深度 ≤ MAX_CHECK_DEPTH 时生效）。
  it('depth boundary: standard keys inside list elements sit one level deeper than on the holding map', () => {
    // (a) a=1, b=2, items 值=3, 元素=3, data 值=4：items 持有 map b=2 ≤ 2 → 检查但
    //     仅 1 条不截断；data 持有 map（元素）=3 > 2 → 不检查 → 不截断、无任何标记
    const caseA = { a: { b: { items: [{ data: [1, 2, 3, 4, 5] }] } } };
    expect(applyMaxRows(structuredClone(caseA), 2)).toEqual(caseA);
    // (b) result=1, list 值=2, 元素=2, data 值=3：data 持有 map（元素）=2 ≤ 2 → 检查
    //     → 截断为 2 条，标记写元素 map（与钉定版 Kotlin 行为逐字一致）
    expect(applyMaxRows({ result: { list: [{ data: [1, 2, 3, 4, 5] }] } }, 2)).toEqual({
      result: { list: [{ data: [1, 2], _truncated: true, _truncated_max_rows: 2 }] },
    });
    // (b') 深度恰为 2 的持有 map 上的标准键：检查 → 截断，标记写 b
    expect(applyMaxRows({ a: { b: { items: [1, 2, 3, 4, 5] } } }, 2)).toEqual({
      a: { b: { items: [1, 2], _truncated: true, _truncated_max_rows: 2 } },
    });
    // (c) 最浅可截断位：根数组元素 = 0 层，data 持有 map = 0 ≤ 2 → 检查 → 标记写元素
    expect(applyMaxRows([{ data: [1, 2, 3, 4, 5] }], 2)).toEqual([
      { data: [1, 2], _truncated: true, _truncated_max_rows: 2 },
    ]);
  });

  it('applyMaxRows with zero truncates in-range non-empty collections to empty with markers', () => {
    // 对位 Kotlin subList(0, 0)：包装对象写标记、同级元数据收敛
    expect(applyMaxRows({ items: [1, 2, 3], has_more: true }, 0)).toEqual({
      items: [],
      has_more: false,
      _truncated: true,
      _truncated_max_rows: 0,
    });
    // 根数组 → 空且无标记（无包装对象可挂）
    expect(applyMaxRows([1, 2], 0)).toEqual([]);
    // 空集合不触发截断（长度 0 不 > 0）
    expect(applyMaxRows({ items: [] }, 0)).toEqual({ items: [] });
  });

  it('applyMaxRows requires a non-negative integer maxRows (eager throw in both languages)', () => {
    // 负数或非整数（小数 / NaN / ±Infinity）即刻抛普通 Error——0 保持今日
    // 语义（非空标准集合收敛为空 + 标记；根数组收敛为空无标记）
    expect(() => applyMaxRows([1, 2, 3, 4, 5], -1)).toThrow(
      'applyMaxRows: maxRows must be a non-negative integer (got -1)',
    );
    expect(() => applyMaxRows({ items: [1, 2, 3] }, -3)).toThrow();
    expect(() => applyMaxRows({ items: [1, 2, 3] }, 1.5)).toThrow(/non-negative integer/);
    expect(() => applyMaxRows([1, 2, 3], Number.NaN)).toThrow(/non-negative integer/);
    expect(() => applyMaxRows([1, 2, 3], Number.POSITIVE_INFINITY)).toThrow(/non-negative integer/);
    // 0 语义不变
    expect(applyMaxRows({ items: [1, 2] }, 0)).toEqual({ items: [], _truncated: true, _truncated_max_rows: 0 });
    expect(applyMaxRows([1, 2], 0)).toEqual([]);
  });
});

describe('obligationsFromWire（与 Kotlin ToolObligations.fromWire 同规则）', () => {
  it('obligationsFromWire absent data_scope falls back to SELF', () => {
    expect(obligationsFromWire(null)).toEqual({
      dataScope: { scope: 'self', subjectMembershipUuid: null, subjectIdentityUuid: null, orgUuids: [] },
      maskFields: [],
      maxRows: null,
    });
    // 与 Kotlin fromWire 同规则：data_scope 缺失/非对象 → 整体 strictest 短路
    // （mask_fields / max_rows 一并不采纳，PEP 不得自选更宽口径）
    const out = obligationsFromWire({ mask_fields: ['phone'], max_rows: 5 });
    expect(out.dataScope.scope).toBe('self');
    expect(out.dataScope.orgUuids).toEqual([]);
    expect(out.maskFields).toEqual([]);
    expect(out.maxRows).toBeNull();
    // data_scope 在场时 mask_fields / max_rows 正常解析，SELF 兜底不影响其余义务
    const full = obligationsFromWire({ data_scope: { type: 'self' }, mask_fields: ['phone'], max_rows: 5 });
    expect(full.dataScope.scope).toBe('self');
    expect(full.maskFields).toEqual(['phone']);
    expect(full.maxRows).toBe(5);
    expect(applyObligations({ phone: '1' }, full)).toEqual({ phone: '***' });
  });

  it('dept_only maps to DEPT explicitly (no generic lookup)', () => {
    const out = obligationsFromWire({ data_scope: { type: 'dept_only', org_uuids: ['o-1', 'o-2'] } });
    expect(out.dataScope.scope).toBe('dept');
    expect(out.dataScope.orgUuids).toEqual(['o-1', 'o-2']);
  });

  it('unknown or case-mismatched data_scope type fails closed to SELF', () => {
    expect(obligationsFromWire({ data_scope: { type: 'DEPT_ONLY' } }).dataScope.scope).toBe('self');
    expect(obligationsFromWire({ data_scope: { type: 'dept' } }).dataScope.scope).toBe('self');
    expect(obligationsFromWire({ data_scope: { type: null } }).dataScope.scope).toBe('self');
    expect(obligationsFromWire({ data_scope: 'not-an-object' }).dataScope.scope).toBe('self');
  });

  it('org_uuids kept only for constrained scopes (deduped, string-filtered)', () => {
    expect(obligationsFromWire({ data_scope: { type: 'all', org_uuids: ['o-1'] } }).dataScope.orgUuids).toEqual([]);
    expect(obligationsFromWire({ data_scope: { type: 'self', org_uuids: ['o-1'] } }).dataScope.orgUuids).toEqual([]);
    expect(
      obligationsFromWire({ data_scope: { type: 'custom', org_uuids: ['o-1', 7, null, 'o-1'] } }).dataScope.orgUuids,
    ).toEqual(['o-1']);
  });

  it('max_rows accepts integers 0..2147483647; 0 is honored, out-of-band values are unsent', () => {
    const ds = { type: 'self' };
    // 0 是合法上限，照常下发 → maxRows = 0
    expect(obligationsFromWire({ data_scope: ds, max_rows: 0 }).maxRows).toBe(0);
    expect(obligationsFromWire({ data_scope: ds, max_rows: 1 }).maxRows).toBe(1);
    expect(obligationsFromWire({ data_scope: ds, max_rows: 2147483647 }).maxRows).toBe(2147483647);
    // 负数 / 字符串 / 小数 / NaN / 超出 Int32 上限 → 视为未下发（null）
    expect(obligationsFromWire({ data_scope: ds, max_rows: -3 }).maxRows).toBeNull();
    expect(obligationsFromWire({ data_scope: ds, max_rows: '50' }).maxRows).toBeNull();
    expect(obligationsFromWire({ data_scope: ds, max_rows: 2.5 }).maxRows).toBeNull();
    expect(obligationsFromWire({ data_scope: ds, max_rows: Number.NaN }).maxRows).toBeNull();
    expect(obligationsFromWire({ data_scope: ds, max_rows: 2147483648 }).maxRows).toBeNull();
    // 0 下发的执行语义（对位 Kotlin subList(0, 0)：收敛为空 + 标记）
    const zero = obligationsFromWire({ data_scope: ds, max_rows: 0 });
    expect(applyObligations({ items: [1, 2, 3] }, zero)).toEqual({
      items: [],
      _truncated: true,
      _truncated_max_rows: 0,
    });
  });

  it('mask_fields non-array throws IamError (never degrades to no-masking)', () => {
    const ds = { type: 'self' };
    expect(() => obligationsFromWire({ data_scope: ds, mask_fields: 'not-array' })).toThrow(IamError);
    expect(() => obligationsFromWire({ data_scope: ds, mask_fields: 42 })).toThrow(IamError);
    expect(() => obligationsFromWire({ data_scope: ds, mask_fields: { nope: 1 } })).toThrow(IamError);
    // null / 缺键 → 空集（原语义不变）；数组内非字符串项仍过滤（不抛）
    expect(obligationsFromWire({ data_scope: ds, mask_fields: null }).maskFields).toEqual([]);
    expect(obligationsFromWire({ data_scope: ds }).maskFields).toEqual([]);
    expect(obligationsFromWire({ data_scope: ds, mask_fields: ['a', 7, 'b'] }).maskFields).toEqual(['a', 'b']);
    // 本 kit 终态错误一律 IamError（502 = 上游 wire 契约破坏）
    let err: unknown;
    try {
      obligationsFromWire({ data_scope: ds, mask_fields: 'not-array' });
    } catch (e) {
      err = e;
    }
    expect((err as IamError).code).toBe(502);
  });

  it('malformed mask_fields throws even when data_scope is malformed (precedence ruling)', () => {
    // 优先级钉定：mask_fields 畸形先于 data_scope 短路抛出——「降级为
    // 不掩码」等于静默放大数据泄漏面，绝不允许
    expect(() => obligationsFromWire({ data_scope: 'not-an-object', mask_fields: 'oops' })).toThrow(IamError);
    expect(() => obligationsFromWire({ mask_fields: 'oops' })).toThrow(IamError);
  });
});

describe('RFC 9728 发现 helper（§4.2 第 1/2 条）', () => {
  it('protectedResourceMetadata emits v1 shape', () => {
    const out = protectedResourceMetadata({
      resource: 'https://crm.example.com/api/v1/agent/mcp',
      authorizationServers: ['https://iam.example.com'],
      scopesSupported: ['openid', 'profile', 'tool:read', 'tool:execute'],
      providerCode: 'example-crm',
    });
    expect(Object.keys(out)).toEqual([
      'resource',
      'authorization_servers',
      'scopes_supported',
      'bearer_methods_supported',
      'uiam_tool_provider_code',
      'uiam_utis_version',
    ]);
    expect(out['resource']).toBe('https://crm.example.com/api/v1/agent/mcp');
    expect(out['authorization_servers']).toEqual(['https://iam.example.com']);
    expect(out['scopes_supported']).toEqual(['openid', 'profile', 'tool:read', 'tool:execute']);
    expect(out['bearer_methods_supported']).toEqual(['header']);
    expect(out['uiam_tool_provider_code']).toBe('example-crm');
    expect(out['uiam_utis_version']).toBe('1.0');
    // utisVersion 显式覆盖
    expect(protectedResourceMetadata({
      resource: 'https://x',
      authorizationServers: ['https://as'],
      providerCode: 'p',
      utisVersion: '1.1',
    })['uiam_utis_version']).toBe('1.1');
  });

  it('wwwAuthenticateChallenge formats bearer challenge', () => {
    expect(wwwAuthenticateChallenge('https://host.example.com/.well-known/oauth-protected-resource')).toBe(
      'Bearer realm="uiam", resource_metadata="https://host.example.com/.well-known/oauth-protected-resource"',
    );
  });
});

describe('createUiamToolPolicyAdapter（uiam 模式缺省策略适配器）', () => {
  it('createUiamToolPolicyAdapter maps programmatic response', async () => {
    const decideProgrammatic = vi.fn(async (_req: ProgrammaticDecisionRequest) => ALLOW_RESPONSE);
    const adapter = createUiamToolPolicyAdapter(fakeUiamClient(decideProgrammatic));
    const result = await adapter.decide(PRINCIPAL, REQUEST);
    expect(result.allowed).toBe(true);
    expect(result.outcome).toBe('ALLOW');
    expect(result.decisionId).toBe('dec-1');
    expect(result.effectiveAutonomyLevel).toBe('L2_BOUNDED');
    expect(result.obligations.dataScope.scope).toBe('dept_and_sub');
    expect(result.obligations.dataScope.orgUuids).toEqual(['org-1', 'org-2']);
    expect(result.obligations.maskFields).toEqual(['phone', 'id_card']);
    expect(result.obligations.maxRows).toBe(50);
    expect(result.remediation).toBeNull();

    // wire 请求键（snake_case；含增补的 caller_jti / caller_api_key_uuid 透传）
    expect(decideProgrammatic).toHaveBeenCalledTimes(1);
    const sent = decideProgrammatic.mock.calls[0]![0];
    expect(sent.subject_membership_uuid).toBe('m-1');
    expect(sent.agent_uuid).toBe('ag-1');
    expect(sent.tool).toEqual({ name: 'lead.list', category: 'connector', risk_level: 'read' });
    expect(sent.action_args).toEqual({ q: 'x' });
    expect(sent.mandate_token).toBe('mt-1');
    const ctx = sent.context as Record<string, unknown>;
    expect(ctx['caller_jti']).toBe('jti-1');
    expect(ctx['caller_api_key_uuid']).toBe('key-9');
    expect(ctx['caller_act_chain']).toBe('[{"agent":"ag-1"}]');
    expect(ctx['entry_channel']).toBe('api_pat');
    expect(ctx['caller_client_id']).toBe('codex');
    expect(ctx['client_trust_level']).toBe('VERIFIED_S2S');
    expect(ctx['delegation_mode']).toBe('delegated');
    expect(ctx['biz_ref']).toBe('biz-1');
    expect(ctx['call_id']).toBe('call-1');
  });

  it('createUiamToolPolicyAdapter passes blocked outcomes and remediation through', async () => {
    const adapter = createUiamToolPolicyAdapter(fakeUiamClient(vi.fn(async () => BLOCKED_RESPONSE)));
    const result = await adapter.decide(PRINCIPAL, REQUEST);
    expect(result.allowed).toBe(false);
    expect(result.outcome).toBe('APPROVAL_REQUIRED');
    expect(result.reasonCode).toBe('HITL_APPROVAL_REQUIRED');
    // 无 obligations → strictest 兜底（SELF / 空 mask / 不限行）
    expect(result.obligations.dataScope.scope).toBe('self');
    expect(result.obligations.maskFields).toEqual([]);
    expect(result.obligations.maxRows).toBeNull();
    // remediation 透传（snake_case wire 形态）
    expect(result.remediation?.type).toBe('APPROVAL_REQUIRED');
    expect(result.remediation?.approval_id).toBe('apr-1');
  });

  it('createUiamToolPolicyAdapter fails loud on unknown decision wire code', async () => {
    const adapter = createUiamToolPolicyAdapter(
      fakeUiamClient(vi.fn(async () => ({ ...ALLOW_RESPONSE, decision: 'WEIRD' }))),
    );
    // 本 kit 终态错误一律 IamError（502 = 上游 wire 契约破坏）
    await expect(adapter.decide(PRINCIPAL, REQUEST)).rejects.toThrow(IamError);
    await expect(adapter.decide(PRINCIPAL, REQUEST)).rejects.toThrow('Unknown ToolDecisionOutcome wire code: WEIRD');
    let err: unknown;
    try {
      await adapter.decide(PRINCIPAL, REQUEST);
    } catch (e) {
      err = e;
    }
    expect((err as IamError).code).toBe(502);
  });

  it('createUiamToolPolicyAdapter fails loud on allowed/decision inconsistency', async () => {
    // wire.allowed 必须与 outcome 同相（ALLOW ⇔ true），自相矛盾的裁决对
    // 绝不透传（IamError 502 = 上游 wire 契约破坏；两语言同规）
    const allowSaysFalse = createUiamToolPolicyAdapter(
      fakeUiamClient(vi.fn(async () => ({ ...ALLOW_RESPONSE, allowed: false }))),
    );
    await expect(allowSaysFalse.decide(PRINCIPAL, REQUEST)).rejects.toThrow(IamError);
    let err: unknown;
    try {
      await allowSaysFalse.decide(PRINCIPAL, REQUEST);
    } catch (e) {
      err = e;
    }
    expect((err as IamError).code).toBe(502);

    const blockedSaysTrue = createUiamToolPolicyAdapter(
      fakeUiamClient(vi.fn(async () => ({ ...BLOCKED_RESPONSE, allowed: true }))),
    );
    await expect(blockedSaysTrue.decide(PRINCIPAL, REQUEST)).rejects.toThrow(/inconsistent with decision/);

    // 同相的裁决对照常通过（allowed 由 outcome 派生）
    const denyConsistent = createUiamToolPolicyAdapter(
      fakeUiamClient(vi.fn(async () => ({ ...ALLOW_RESPONSE, decision: 'DENY', allowed: false }))),
    );
    await expect(denyConsistent.decide(PRINCIPAL, REQUEST)).resolves.toMatchObject({
      allowed: false,
      outcome: 'DENY',
    });
  });

  it('createUiamToolPolicyAdapter rethrows pdp failures (fail-closed rendering is the host duty)', async () => {
    const adapter = createUiamToolPolicyAdapter(
      fakeUiamClient(vi.fn(async () => {
        throw new Error('pdp down');
      })),
    );
    await expect(adapter.decide(PRINCIPAL, REQUEST)).rejects.toThrow('pdp down');
  });
});

describe('createToolPepEngine（local/uiam 双模门面）', () => {
  const access: ToolAccessAdapter = {
    verify: vi.fn(async (authorizationHeader: string | null, requestPath: string): Promise<ToolAccessResult> => {
      expect(requestPath).toBe('/mcp');
      if (authorizationHeader === 'Bearer good') {
        return { allowed: true, principal: PRINCIPAL };
      }
      return {
        allowed: false,
        status: 401,
        errorCode: 'invalid_token',
        wwwAuthenticateChallenge: 'Bearer realm="uiam", resource_metadata="https://x/.well-known/oauth-protected-resource"',
      };
    }),
  };

  it('createToolPepEngine mode validation', () => {
    expect(() => createToolPepEngine({ mode: 'local', access })).toThrow();
    expect(() => createToolPepEngine({ mode: 'uiam', access })).toThrow();
    expect(() => createToolPepEngine({ mode: 'uiam', access, uiamClient: fakeUiamClient(vi.fn()) })).not.toThrow();
    expect(() => createToolPepEngine({ mode: 'local', access, policy: { decide: async () => ALLOW_RESULT } })).not.toThrow();
  });

  it('createToolPepEngine config drops manifestPublisher (hosts use the publisher directly)', () => {
    // 引擎不暴露 publish——manifestPublisher 已移出配置类型，宿主直用
    // publisher（端口 3 不经门面）。类型层钉死：字面量传入多余键必须编译失败。
    expect(() =>
      createToolPepEngine({
        mode: 'local',
        access,
        // @ts-expect-error 引擎不暴露 publish：manifestPublisher 已从 ToolPepEngineConfig 移除
        manifestPublisher: noopToolManifestPublisher,
      }),
    ).toThrow(IamError);
  });

  it('createToolPepEngine uiam mode defaults policy to the uiam adapter', async () => {
    const decideProgrammatic = vi.fn(async () => ALLOW_RESPONSE);
    const engine = createToolPepEngine({ mode: 'uiam', access, uiamClient: fakeUiamClient(decideProgrammatic) });
    const result = await engine.decide(PRINCIPAL, REQUEST);
    expect(result.outcome).toBe('ALLOW');
    expect(decideProgrammatic).toHaveBeenCalledTimes(1);
  });

  it('createToolPepEngine delegates verify and enforceObligations', async () => {
    const engine = createToolPepEngine({
      mode: 'uiam',
      access,
      uiamClient: fakeUiamClient(vi.fn()),
    });
    const allowed = await engine.verify('Bearer good', '/mcp');
    expect(allowed).toEqual({ allowed: true, principal: PRINCIPAL });
    const denied = await engine.verify(null, '/mcp');
    expect(denied).toEqual({
      allowed: false,
      status: 401,
      errorCode: 'invalid_token',
      wwwAuthenticateChallenge: 'Bearer realm="uiam", resource_metadata="https://x/.well-known/oauth-protected-resource"',
    });
    // enforceObligations 即 applyObligations（先 mask 后 truncate）
    const enforced = engine.enforceObligations(VECTORS[11]!.input, obligationsOf(VECTORS[11]!));
    expect(enforced).toEqual(VECTORS[11]!.expected);
    expect(engine.enforceObligations(VECTORS[5]!.input, null)).toEqual(VECTORS[5]!.input);
  });
});

describe('noopToolManifestPublisher（对位 Kotlin Noop）', () => {
  it('noopToolManifestPublisher returns zeroed result', async () => {
    const manifest: ToolProviderManifest = {
      schema_version: 'utis/1.0',
      provider_type: 'native_dual_mode',
      display_name: 'example-crm',
      resource_indicator: 'https://crm.example.com/api/v1/agent/mcp',
      permissions: [],
      tools: [],
    };
    await expect(noopToolManifestPublisher.publish(manifest)).resolves.toEqual({
      provider_uuid: '',
      tools_created: 0,
      tools_updated: 0,
      tools_marked_stale: 0,
      permissions_synced: 0,
      manifest_hash: '',
    });
  });
});
