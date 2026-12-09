import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import {
  ACCESS_TOKEN_TYPE,
  TOKEN_EXCHANGE_GRANT_TYPE,
  UiamAgentClient,
  UiamCaepVerifier,
  UiamTokenExchangeClient,
} from './agent.ts';
import type { UiamConfig } from './config.ts';

const BASE_CONFIG: UiamConfig = {
  baseUrl: 'https://iam.example.com',
  tenantCode: 'acme',
  clientId: 'example-broker',
  clientSecret: 'broker-secret',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('UiamTokenExchangeClient', () => {
  it('exchanges delegated human token with target_agent_uuid and resource', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const params = new URLSearchParams(String(init?.body ?? ''));
      expect(params.get('grant_type')).toBe(TOKEN_EXCHANGE_GRANT_TYPE);
      expect(params.get('subject_token')).toBe('human-jwt');
      expect(params.get('subject_token_type')).toBe(ACCESS_TOKEN_TYPE);
      expect(params.get('target_agent_uuid')).toBe('ag-uuid-1');
      expect(params.get('resource')).toBe('https://mcp.example.com');
      expect(params.get('client_id')).toBe('example-broker');
      return jsonResponse({
        access_token: 'delegated-jwt',
        token_type: 'Bearer',
        expires_in: 300,
      });
    });

    const client = new UiamTokenExchangeClient(BASE_CONFIG, fetchMock as unknown as typeof fetch);
    const result = await client.exchangeDelegatedForAgent({
      subjectToken: 'human-jwt',
      targetAgentUuid: 'ag-uuid-1',
      scope: 'agent:tools.exec',
      resource: 'https://mcp.example.com',
    });

    expect(result.access_token).toBe('delegated-jwt');
    expect(result.expires_in).toBe(300);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('exchanges B9 external execution token with optional target_agent_uuid and extra_claims', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const params = new URLSearchParams(String(init?.body ?? ''));
      expect(params.get('principal_type')).toBe('workflow-runner');
      expect(params.get('principal_id')).toBe('run-uuid-9');
      expect(params.get('tenant_id')).toBe('tenant-uuid-1');
      expect(params.get('user_id')).toBe('mem-alice');
      expect(params.get('target_agent_uuid')).toBe('ag-uuid-9');
      expect(JSON.parse(params.get('extra_claims') ?? '{}')).toEqual({ run_uuid: 'run-uuid-9' });
      return jsonResponse({ access_token: 'exec-jwt', expires_in: 1800 });
    });

    const client = new UiamTokenExchangeClient(BASE_CONFIG, fetchMock as unknown as typeof fetch);
    const result = await client.exchangeForExternalExecution({
      principalType: 'workflow-runner',
      principalId: 'run-uuid-9',
      tenantId: 'tenant-uuid-1',
      userId: 'mem-alice',
      targetAgentUuid: 'ag-uuid-9',
      extraClaims: { run_uuid: 'run-uuid-9' },
    });

    expect(result.access_token).toBe('exec-jwt');
  });
});

describe('UiamAgentClient', () => {
  it('calls Programmatic PDP, Broker Agent upsert/retire, Mandate exchange, and Sub-Agent introspect', async () => {
    const calls: Array<{ url: string; method: string; auth?: string; body?: unknown }> = [];
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (url.endsWith('/oidc/token')) {
        return jsonResponse({ access_token: 's2s-token', expires_in: 600 });
      }
      const parsedBody =
        typeof init?.body === 'string' && init.body.startsWith('{') ? JSON.parse(init.body) : init?.body;
      calls.push({ url, method, auth: headers.Authorization, body: parsedBody });

      if (url.endsWith('/v1/authz/decisions')) {
        return jsonResponse({
          decision_id: 'dec-1',
          allowed: false,
          decision: 'APPROVAL_REQUIRED',
          reason_code: 'BOUNDARY_REQUIRES_APPROVAL',
          effective_autonomy_level: 'L1_SUPERVISED',
          remediation: { type: 'APPROVAL_REQUIRED', approval_id: 'appr-1', sod_enforced: true },
          evaluated_layers: ['AGENT_LIFECYCLE', 'TEMPLATE_BOUNDARY', 'RBAC', 'ABAC', 'BUDGET', 'HITL'],
        });
      }
      if (url.includes('/v1/broker/agents/agent-ext-1') && method === 'PUT') {
        return jsonResponse({
          agent_uuid: 'ag-uuid-1',
          external_agent_id: 'agent-ext-1',
          hosting_mode: 'PLATFORM_HOSTED',
          lifecycle_status: 'ACTIVE',
          autonomy_level: 'L2_BOUNDED',
          allow_delegation: true,
          created: true,
        });
      }
      if (url.endsWith('/v1/broker/mandates/exchange')) {
        return jsonResponse({
          approval_id: 'appr-1',
          mandate_token: 'mnd_secret_token',
          mandate_expires_at: '2026-12-05T00:30:00Z',
          tool_name: 'erp_refund',
          action_args_hash: 'sha256-abc',
        });
      }
      if (url.endsWith('/v1/agents/sub-tokens/introspect')) {
        return jsonResponse({ active: true, task_id: 'task-1', depth: 1 });
      }
      return jsonResponse({});
    });

    const client = new UiamAgentClient(BASE_CONFIG, fetchMock as unknown as typeof fetch);

    const decision = await client.decideProgrammatic({
      agent_uuid: 'ag-uuid-1',
      subject_membership_uuid: 'mem-alice',
      tool: { name: 'erp_refund', category: 'connector', risk_level: 'write' },
      action_args: { amount: 500 },
      context: { entry_channel: 'mcp_external', interaction_mode: 'interactive' },
    });
    expect(decision.decision).toBe('APPROVAL_REQUIRED');
    expect(decision.remediation?.approval_id).toBe('appr-1');

    const agent = await client.upsertHostedAgent('agent-ext-1', {
      display_name: 'Finance Copilot',
      autonomy_level: 'L2_BOUNDED',
    });
    expect(agent.agent_uuid).toBe('ag-uuid-1');

    const mandate = await client.exchangeMandateCode('mxc_once_123');
    expect(mandate.mandate_token).toBe('mnd_secret_token');

    const introspect = await client.introspectSubAgentToken('sub-tok-xyz');
    expect(introspect.active).toBe(true);
    expect(calls.every((c) => c.auth === 'Bearer s2s-token')).toBe(true);
    const introspectCall = calls.find((c) => c.url.endsWith('/v1/agents/sub-tokens/introspect'));
    expect(introspectCall?.body).toEqual({ sub_token: 'sub-tok-xyz' });
  });
});

/**
 * 远端服务端出站授权响应黄金样本（逐字节拷贝）；
 * 值是占位符，形状即契约。
 */
const OUTBOUND_FIXTURE = {
  decision: 'decision',
  decision_id: 'decisionId',
  reason: 'reason',
  obligations: {
    sample_key: 'sample_value',
  },
  tool_name: 'toolName',
  provider_code: 'providerCode',
  credential: {
    access_token: 'accessToken',
    token_type: 'tokenType',
    expires_at: '2026-01-01T00:00:00Z',
    scopes: ['scopes'],
  },
  consent: {
    authorize_url: 'authorizeUrl',
    provider_code: 'providerCode',
    required_scopes: ['requiredScopes'],
    expires_in: 1,
  },
  remediation: {
    type: 'type',
    approval_id: 'approvalId',
    approval_url: 'approvalUrl',
    approver_routing: 'approverRouting',
    sod_enforced: true,
    args_sha256: 'argsSha256',
    consent_url: 'consentUrl',
    provider_code: 'providerCode',
    retry_after_seconds: 1,
  },
};

describe('UiamAgentClient.authorizeOutbound', () => {
  it('authorizeOutbound returns fixture-shaped decision envelope', async () => {
    const calls: Array<{ url: string; body?: unknown }> = [];
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/oidc/token')) {
        return jsonResponse({ access_token: 's2s-token', expires_in: 600 });
      }
      calls.push({ url, body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> });
      return jsonResponse(OUTBOUND_FIXTURE);
    });

    const client = new UiamAgentClient(BASE_CONFIG, fetchMock as unknown as typeof fetch);
    const res = await client.authorizeOutbound({ tool_name: 'send_feishu_msg', provider_code: 'feishu' });

    // 9 个顶层 wire 键全部钉死（decision / decision_id / reason / obligations /
    // tool_name / provider_code / credential / consent / remediation，递归比对）
    expect(res).toMatchObject(OUTBOUND_FIXTURE);
    expect(Object.keys(res)).not.toContain('status');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url.endsWith('/v1/agents/outbound/authorize')).toBe(true);
    expect(calls[0]?.body).toMatchObject({ tool_name: 'send_feishu_msg', provider_code: 'feishu' });
  });

  it('request serializes mandate/risk fields snake_case', async () => {
    let captured: Record<string, unknown> = {};
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith('/oidc/token')) {
        return jsonResponse({ access_token: 's2s-token', expires_in: 600 });
      }
      captured = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return jsonResponse(OUTBOUND_FIXTURE);
    });

    const client = new UiamAgentClient(BASE_CONFIG, fetchMock as unknown as typeof fetch);
    await client.authorizeOutbound({
      tool_name: 'send_feishu_msg',
      mandate_token: 'mnd-1',
      tool_risk_level: 'write',
      tool_category: 'connector',
      context: { entry_channel: 'mcp_external' },
    });

    expect(captured.mandate_token).toBe('mnd-1');
    expect(captured.tool_risk_level).toBe('write');
    expect(captured.tool_category).toBe('connector');
    expect(captured.context).toEqual({ entry_channel: 'mcp_external' });
  });
});

describe('UiamCaepVerifier', () => {
  it('verifies raw-body HMAC-SHA256 signature and parses agent lifecycle webhook events', () => {
    const verifier = new UiamCaepVerifier();
    const secret = 'whsec_test_123';
    const rawBody = JSON.stringify({
      event: 'agent.approval.decided',
      tenant_code: 'acme',
      data: {
        approval_id: 'appr-99',
        status: 'APPROVED',
        biz_ref: 'run-abc',
        call_id: 'call-1',
        mandate_exchange_code: 'mxc_12345',
      },
    });
    const sig = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;

    expect(verifier.verifyWebhookSignature(rawBody, sig, secret)).toBe(true);
    expect(verifier.verifyWebhookSignature(`${rawBody} `, sig, secret)).toBe(false);
    expect(verifier.verifyWebhookSignature(rawBody, 'sha256=deadbeef', secret)).toBe(false);

    const parsed = verifier.parseWebhookEvent(rawBody);
    expect(parsed.event).toBe('agent.approval.decided');
    expect(parsed.data['mandate_exchange_code']).toBe('mxc_12345');
  });
});
