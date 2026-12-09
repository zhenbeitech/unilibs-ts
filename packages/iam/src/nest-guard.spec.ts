/**
 * Nest guard 骨架测试（REST_API_STANDARD §九 的执行面）：
 * Bearer 解析纪律、IamError → HttpException 映射、Principal 挂载、
 * 权限码守卫与 tier 守卫两个正交执行点。
 */

import { describe, expect, it } from 'vitest';

import { ForbiddenException, HttpException, UnauthorizedException } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';

import { IamError, IamPendingError, PENDING_TENANT_SELECTION } from './api/index.ts';
import type { IamService } from './api/index.ts';
import { createIam } from './facade.ts';
import {
  IamAuthGuard,
  PRINCIPAL_KEY,
  createIamPermissionGuard,
  createIamTierGuard,
  getPrincipal,
} from './nest/index.ts';

function fakeContext(request: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

const stubIam = (verifyImpl: (token: string) => Promise<unknown>): IamService =>
  ({ verify: verifyImpl }) as unknown as IamService;

describe('IamAuthGuard（鉴权链第一道）', () => {
  it('缺头 / 非 Bearer 方案 / 空Bearer → 401 UnauthorizedException', async () => {
    const iam = createIam({ local: { bcryptCost: 4 } });
    const guard = new IamAuthGuard(iam);
    for (const headers of [
      {},
      { authorization: 'Basic dXNlcjpwYXNz' },
      { authorization: 'Bearer ' },
      { authorization: '' },
    ]) {
      await expect(guard.canActivate(fakeContext({ headers }))).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    }
  });

  it('有效令牌 → true，Principal 挂到请求（getPrincipal 取回）', async () => {
    const iam = createIam({ local: { bcryptCost: 4 } });
    await iam.register({ identifier: 'alice', password: 'secret12' });
    const sess = await iam.login({ identifier: 'alice', password: 'secret12' });
    const guard = new IamAuthGuard(iam);
    const request: Record<string, unknown> = {
      headers: { authorization: `Bearer ${sess.token}` },
    };
    await expect(guard.canActivate(fakeContext(request))).resolves.toBe(true);
    expect(getPrincipal(request)?.identifier).toBe('alice');
    expect(request.user).toBeUndefined(); // 骨架不霸占 user 键
  });

  it('IamError 映射：401 → Unauthorized，403 → Forbidden（非活跃身份断流路径）', async () => {
    const guard403 = new IamAuthGuard(
      stubIam(async () => {
        throw new IamError(403, 'forbidden');
      }),
    );
    await expect(
      guard403.canActivate(fakeContext({ headers: { authorization: 'Bearer x' } })),
    ).rejects.toBeInstanceOf(ForbiddenException);
    const guard401 = new IamAuthGuard(
      stubIam(async () => {
        throw new IamError(401, 'unauthorized');
      }),
    );
    await expect(
      guard401.canActivate(fakeContext({ headers: { authorization: 'Bearer x' } })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('PendingError（中间门）→ HttpException 携带 kind 与中间凭证', async () => {
    const guard = new IamAuthGuard(
      stubIam(async () => {
        throw new IamPendingError({
          code: 409,
          kind: PENDING_TENANT_SELECTION,
          selectionToken: 's-1',
          availableTenants: [{ id: 't1', code: 'acme', name: 'Acme', logo: '' }],
        });
      }),
    );
    const err = await guard.canActivate(fakeContext({ headers: { authorization: 'Bearer x' } })).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpException);
    const httpErr = err as HttpException;
    expect(httpErr.getStatus()).toBe(409);
    const body = httpErr.getResponse() as Record<string, unknown>;
    expect(body.kind).toBe('tenant_selection_required');
    expect(body.selection_token).toBe('s-1');
    expect(body.available_tenants).toHaveLength(1);
  });

  it('未知错误兜底为 401（fail-closed）', async () => {
    const guard = new IamAuthGuard(
      stubIam(async () => {
        throw new Error('db down');
      }),
    );
    await expect(guard.canActivate(fakeContext({ headers: { authorization: 'Bearer x' } }))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});

describe('权限码守卫（操作判定，第二道）', () => {
  const principal = (codes: string[]) => ({
    id: 'i-1',
    identifier: 'u',
    displayName: '',
    email: '',
    phone: '',
    avatar: '',
    status: 'normal',
    sessionId: 's',
    permissionCodes: codes,
    tier: '',
    tenantCode: '',
    dataScope: '',
    principalType: '',
  });

  it('所需码为 AND 语义：缺一 → 403', async () => {
    const guard: CanActivate = createIamPermissionGuard('doc:read', 'doc:write');
    const ok = fakeContext({ [PRINCIPAL_KEY]: principal(['doc:write', 'doc:read']) });
    await expect(guard.canActivate(ok)).resolves.toBe(true);
    const lacking = fakeContext({ [PRINCIPAL_KEY]: principal(['doc:read']) });
    await expect(guard.canActivate(lacking)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('无 Principal（auth 守卫未先行）→ 401', async () => {
    const guard: CanActivate = createIamPermissionGuard('doc:read');
    await expect(guard.canActivate(fakeContext({}))).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe('tier 守卫（受众判定，与权限码正交）', () => {
  const principal = (tier: string) => ({
    id: 'i-1',
    identifier: 'u',
    displayName: '',
    email: '',
    phone: '',
    avatar: '',
    status: 'normal',
    sessionId: 's',
    permissionCodes: [],
    tier,
    tenantCode: '',
    dataScope: '',
    principalType: '',
  });

  it('严格相等：匹配放行，不匹配/空 tier → 403（fail-closed）', async () => {
    const guard: CanActivate = createIamTierGuard('enterprise');
    await expect(guard.canActivate(fakeContext({ [PRINCIPAL_KEY]: principal('enterprise') }))).resolves.toBe(true);
    await expect(guard.canActivate(fakeContext({ [PRINCIPAL_KEY]: principal('platform') }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(guard.canActivate(fakeContext({ [PRINCIPAL_KEY]: principal('') }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('无 Principal → 401', async () => {
    const guard: CanActivate = createIamTierGuard('enterprise');
    await expect(guard.canActivate(fakeContext({}))).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
