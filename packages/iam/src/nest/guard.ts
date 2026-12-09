/**
 * NestJS guard 骨架（REST_API_STANDARD §九的执行载体）。
 *
 * 鉴权链：IamAuthGuard（解析 Bearer 凭据 → verify → Principal 挂请求）先行，
 * 宿主按需叠加 createIamPermissionGuard / createIamTierGuard（操作判定/受众
 * 判定两个正交执行点，对位 Go 侧「kit 只提供原语，装配属宿主域」）。免登录
 * 端点经宿主路由元数据豁免，不在本骨架域。凭据只走 Authorization: Bearer 头
 * （§九.2：禁止 query 传 token）。
 *
 * 本子路径 peer 依赖 @nestjs/common（optional，纯 DI 消费方可不装）。
 */

import 'reflect-metadata';

import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  UnauthorizedException,
  Injectable,
} from '@nestjs/common';

import { IamError, IamPendingError } from '../api/errors.ts';
import type { IamService } from '../api/service.ts';
import type { Principal } from '../api/types.ts';

/** 请求对象上挂 Principal 的属性键（Express/Nest request 均为透传袋）。 */
export const PRINCIPAL_KEY = 'iamPrincipal';

/** 从请求对象取回 Principal（IamAuthGuard 已挂；未挂 = 路由未受保护）。 */
export function getPrincipal(request: unknown): Principal | undefined {
  return (request as Record<string, unknown>)[PRINCIPAL_KEY] as Principal | undefined;
}

/** DI token：宿主 provide 时绑定 IamService 实现（local 引擎或将来 uiam 适配）。 */
export const IAM_SERVICE = Symbol('IAM_SERVICE');

function toHttpException(err: unknown): HttpException {
  if (err instanceof HttpException) return err;
  if (err instanceof IamPendingError) {
    // 中间门（MFA/租户选择）：以 JSON 体携带 kind 与中间凭证，宿主前端按分支。
    return new HttpException(
      {
        kind: err.kind,
        mfa_token: err.mfaToken || undefined,
        selection_token: err.selectionToken || undefined,
        available_tenants: err.availableTenants.length > 0 ? err.availableTenants : undefined,
      },
      err.code,
    );
  }
  if (err instanceof IamError) {
    if (err.code === 401) return new UnauthorizedException();
    if (err.code === 403) return new ForbiddenException();
    return new HttpException({ code: err.code, msg: err.msg }, err.code);
  }
  return new UnauthorizedException();
}

function extractBearerToken(request: { headers?: Record<string, unknown> }): string {
  const raw = request.headers?.['authorization'];
  const header = Array.isArray(raw) ? raw[0] : raw;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
    throw new UnauthorizedException();
  }
  const token = header.slice('Bearer '.length).trim();
  if (token === '') throw new UnauthorizedException();
  return token;
}

/** 鉴权守卫：解析 Bearer 凭据 → verify → Principal 挂请求。全局/控制器级挂载。 */
@Injectable()
export class IamAuthGuard implements CanActivate {
  constructor(private readonly iam: IamService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      headers?: Record<string, unknown>;
    }>();
    const token = extractBearerToken(request);
    let principal: Principal;
    try {
      principal = await this.iam.verify(token);
    } catch (err) {
      throw toHttpException(err);
    }
    (request as Record<string, unknown>)[PRINCIPAL_KEY] = principal;
    return true;
  }
}

/** 已认证主体上的操作判定：所需码全集包含（AND）；缺一 → 403。 */
export function requirePermissionCodes(principal: Principal, codes: string[]): void {
  const owned = new Set(principal.permissionCodes ?? []);
  if (!codes.every((code) => owned.has(code))) {
    throw new ForbiddenException();
  }
}

/**
 * 操作粒度权限守卫工厂（§九.3 写端点一律挂权限码）：
 * `@UseGuards(new IamAuthGuard(engine), createIamPermissionGuard('marketing:write'))`。
 * 依赖 IamAuthGuard 先行挂 Principal（守卫顺序：auth → permission）。
 */
export function createIamPermissionGuard(...codes: string[]): CanActivate {
  return {
    async canActivate(context: ExecutionContext): Promise<boolean> {
      const request = context.switchToHttp().getRequest<Record<string, unknown>>();
      const principal = getPrincipal(request);
      if (!principal) throw new UnauthorizedException();
      requirePermissionCodes(principal, codes);
      return true;
    },
  };
}

/**
 * 受众层级守卫工厂：tier 严格相等（空 tier 不匹配任何层级，fail-closed），
 * 与权限码正交。同样依赖 IamAuthGuard 先行。
 */
export function createIamTierGuard(tier: string): CanActivate {
  return {
    async canActivate(context: ExecutionContext): Promise<boolean> {
      const request = context.switchToHttp().getRequest<Record<string, unknown>>();
      const principal = getPrincipal(request);
      if (!principal || principal.id === '') throw new UnauthorizedException();
      if (principal.tier !== tier) throw new ForbiddenException();
      return true;
    },
  };
}
