/**
 * 端到端集成场景：模拟消费方服务以「工厂 + 默认内存存储 +
 * 注册表 + guard 链」接入 Local IAM 的完整生命周期——把新的使用方式整体走通。
 *
 * 场景脚本：平台管理员建档运营账号（RBAC）→ 运营登录（Bearer）→
 * 鉴权链（auth → 权限码 → tier）→ 改档改密 → 微信外部身份静默建档 + 兑换会话 →
 * 登出断流。
 */

import { describe, expect, it } from 'vitest';

import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';

import { ROLE_SUPER_ADMIN, PermissionRegistry, STATUS_NORMAL } from './api/index.ts';
import { createIam } from './facade.ts';
import { IamAuthGuard, createIamPermissionGuard, getPrincipal } from './nest/index.ts';

function fakeContext(request: Record<string, unknown>): ExecutionContext {
  return { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
}

describe('场景：Local IAM 全链路（工单平台示例）', () => {
  it('运营账号生命周期 + 外部身份信任缝', async () => {
    // ---- 装配：注册表（静态 RBAC）+ 工厂（opaque 模式 + 内存存储）----
    const registry = new PermissionRegistry();
    registry.registerRole('ops', ['ticket:read', 'ticket:write']);
    registry.registerRole('auditor', ['ticket:read']);
    const iam = createIam({ local: { bcryptCost: 4, tokenTtlMs: 2 * 3600_000 } }, { registry });

    // ---- 1. 管理员建档（super_admin 免注册直取全集）----
    await iam.register({ identifier: 'root', password: 'root-secret', displayName: 'Root' });
    await iam.assignRoles((await iam.getByIdentifier('root')).id, [ROLE_SUPER_ADMIN]);

    // ---- 2. 运营登录：Bearer 令牌 + 冻结权限码 ----
    await iam.register({ identifier: 'ops1', password: 'ops-secret', displayName: 'Ops One' });
    await iam.assignRoles((await iam.getByIdentifier('ops1')).id, ['ops']);
    const sess = await iam.login({ identifier: 'ops1', password: 'ops-secret' });
    expect(sess.principal.permissionCodes).toEqual(['ticket:read', 'ticket:write']);
    expect(sess.principal.status).toBe(STATUS_NORMAL);

    // ---- 3. 鉴权链：auth 守卫挂 Principal → 权限码守卫放行写面 ----
    const authGuard = new IamAuthGuard(iam);
    const writeGuard = createIamPermissionGuard('ticket:write');
    const request: Record<string, unknown> = {
      headers: { authorization: `Bearer ${sess.token}` },
    };
    await expect(authGuard.canActivate(fakeContext(request))).resolves.toBe(true);
    await expect(writeGuard.canActivate(fakeContext(request))).resolves.toBe(true);
    expect(getPrincipal(request)?.displayName).toBe('Ops One');

    // ---- 4. 审计账号只有读码：写面 403（操作判定与受众判定正交）----
    await iam.register({ identifier: 'audit1', password: 'aud-secret' });
    await iam.assignRoles((await iam.getByIdentifier('audit1')).id, ['auditor']);
    const auditSess = await iam.login({ identifier: 'audit1', password: 'aud-secret' });
    const auditRequest: Record<string, unknown> = {
      headers: { authorization: `Bearer ${auditSess.token}` },
    };
    await expect(authGuard.canActivate(fakeContext(auditRequest))).resolves.toBe(true);
    await expect(writeGuard.canActivate(fakeContext(auditRequest))).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    // ---- 5. 错误口令触发节流计数；成功清零（4 次失败后正确口令仍可进）----
    for (let i = 0; i < 4; i++) {
      await iam.login({ identifier: 'ops1', password: 'nope!' }).catch(() => {});
    }
    await expect(iam.login({ identifier: 'ops1', password: 'ops-secret' })).resolves.toBeTruthy();

    // ---- 6. 改档：Attributes 浅合并进扩展袋 ----
    const opsId = (await iam.getByIdentifier('ops1')).id;
    await iam.updateProfile(opsId, { attributes: { team: 'core' } });
    const afterPatch = await iam.updateProfile(opsId, { attributes: { locale: 'zh' } });
    expect(afterPatch.attributes).toEqual({ team: 'core', locale: 'zh' });

    // ---- 7. 改密：旧口令失效 + 既有 opaque 会话不因改密吊销（Go 同款语义）----
    await iam.changePassword(opsId, { oldPassword: 'ops-secret', newPassword: 'new-secret' });
    await expect(iam.login({ identifier: 'ops1', password: 'ops-secret' })).rejects.toMatchObject({
      code: 401,
    });
    await expect(iam.verify(sess.token)).resolves.toBeTruthy();
    const renewed = await iam.login({ identifier: 'ops1', password: 'new-secret' });
    expect(renewed.token).not.toBe(sess.token);

    // ---- 8. 微信外部身份：静默建档（无口令）+ 兑换会话（信任缝）----
    const wxUser = await iam.ensureIdentity({
      identifier: 'wx-oABC123',
      displayName: 'WeChat Visitor',
      attributes: { source: 'wechat' },
    });
    expect(wxUser.status).toBe(STATUS_NORMAL);
    await expect(iam.login({ identifier: 'wx-oABC123', password: 'anything' })).rejects.toMatchObject({
      code: 401,
    });
    const wxSess = await iam.exchangeSession('wx-oABC123');
    const wxPrincipal = await iam.verify(wxSess.token);
    expect(wxPrincipal.attributes).toEqual({ source: 'wechat' });
    // 访客无权限码：写面 403，auth 面 200。
    const wxRequest: Record<string, unknown> = {
      headers: { authorization: `Bearer ${wxSess.token}` },
    };
    await expect(authGuard.canActivate(fakeContext(wxRequest))).resolves.toBe(true);
    await expect(writeGuard.canActivate(fakeContext(wxRequest))).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    // ---- 9. 登出断流：opaque 可吊销 ----
    await iam.logout(renewed.token);
    const deadRequest: Record<string, unknown> = {
      headers: { authorization: `Bearer ${renewed.token}` },
    };
    await expect(authGuard.canActivate(fakeContext(deadRequest))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    // 其余会话不受影响。
    await expect(iam.verify(wxSess.token)).resolves.toBeTruthy();
  });

  it('场景：jwt 模式下同一装配形态（登出不断流——无吊销能力的契约差异）', async () => {
    const registry = new PermissionRegistry();
    registry.registerRole('ops', ['ticket:write']);
    const iam = createIam(
      { local: { bcryptCost: 4, tokenMode: 'jwt', jwtSecret: 'sk', tokenTtlMs: 3600_000 } },
      { registry },
    );
    await iam.register({ identifier: 'ops1', password: 'ops-secret' });
    await iam.assignRoles((await iam.getByIdentifier('ops1')).id, ['ops']);
    const sess = await iam.login({ identifier: 'ops1', password: 'ops-secret' });

    // 角色降权后：jwt 验签现解析 → 即时生效（与 opaque 冻结语义相反）。
    await iam.assignRoles(sess.principal.id, []);
    const p = await iam.verify(sess.token);
    expect(p.permissionCodes).toEqual([]);

    await iam.logout(sess.token);
    await expect(iam.verify(sess.token)).resolves.toBeTruthy(); // 无吊销：令牌仍有效
  });
});
