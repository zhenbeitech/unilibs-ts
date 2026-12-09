import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { ArgumentsHost, BadRequestException, ForbiddenException, HttpStatus, HttpException, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { BusinessException } from './business-exception.ts';
import { GlobalExceptionFilter } from './global-exceptions-filter.ts';

/**
 * GlobalExceptionFilter —— 全服务唯一 HTTP 错误出口（REST_API_STANDARD §八）
 *
 * 验证所有异常路径落同一形状 { code, msg, trace_id? }，且除三字段外无冗余：
 * HttpException 族 / ValidationPipe 数组 message 取首要 / guard 401/403 /
 * 429 限流文案 / 未接住异常兜底 500 / trace_id 缺席时字段不出现。
 */
describe('GlobalExceptionFilter', () => {
  function createHost(req: Record<string, unknown> = {}) {
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const response = { status, headersSent: false } as unknown as Response;
    const request = { method: 'GET', url: '/api/v1/demo', headers: {}, ...req } as unknown as Request;
    const host = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;
    return { host, response, status, json };
  }

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('HttpException（字符串响应）→ { code: HTTP 状态, msg, trace_id }，无冗余字段', () => {
    const { host, status, json } = createHost({ id: 'req-abc-123' });
    new GlobalExceptionFilter().catch(new NotFoundException('用户不存在'), host);

    expect(status).toHaveBeenCalledWith(404);
    // 整体相等断言：多一个字段都会失败（§八.2 除 code/msg/trace_id 外无冗余）
    expect(json).toHaveBeenCalledWith({ code: 404, msg: '用户不存在', trace_id: 'req-abc-123' });
  });

  it('trace_id 缺席（无 req.id / x-request-id）→ 字段不出现', () => {
    const { host, json } = createHost();
    new GlobalExceptionFilter().catch(new NotFoundException('用户不存在'), host);

    expect(json).toHaveBeenCalledWith({ code: 404, msg: '用户不存在' });
  });

  it('trace_id 回退 x-request-id 头（数组形态取首值）', () => {
    const { host, json } = createHost({ headers: { 'x-request-id': ['hdr-xyz-1'] } });
    new GlobalExceptionFilter().catch(new NotFoundException('用户不存在'), host);

    expect(json).toHaveBeenCalledWith({ code: 404, msg: '用户不存在', trace_id: 'hdr-xyz-1' });
  });

  it('ValidationPipe 的数组 message → 取首要错误', () => {
    const { host, json } = createHost({ id: 'req-1' });
    new GlobalExceptionFilter().catch(new BadRequestException({ message: ['username must be a string', 'password should not be empty'] }), host);

    expect(json).toHaveBeenCalledWith({ code: 400, msg: 'username must be a string', trace_id: 'req-1' });
  });

  it('Nest 内置对象响应（{statusCode, message, error}）→ code = HTTP 状态值', () => {
    const { host, json } = createHost();
    new GlobalExceptionFilter().catch(new UnauthorizedException('未提供认证令牌'), host);

    expect(json).toHaveBeenCalledWith({ code: 401, msg: '未提供认证令牌' });
  });

  it('guard 403（ForbiddenException）→ { code: 403 }', () => {
    const { host, json } = createHost({ id: 'req-2' });
    new GlobalExceptionFilter().catch(new ForbiddenException('权限不足'), host);

    expect(json).toHaveBeenCalledWith({ code: 403, msg: '权限不足', trace_id: 'req-2' });
  });

  it('业务子码 5 位形态（BusinessException code=40901）→ code 落业务码', () => {
    const { host, status, json } = createHost({ id: 'req-3' });
    new GlobalExceptionFilter().catch(new BusinessException('capability not enabled: wecom', HttpStatus.CONFLICT, 40901), host);

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith({ code: 40901, msg: 'capability not enabled: wecom', trace_id: 'req-3' });
  });

  it('异常响应携带数值 error_code 字符串（历史形态）→ 解析为 int code', () => {
    const { host, json } = createHost();
    new GlobalExceptionFilter().catch(new BadRequestException({ message: '子码校验', error_code: '40001' }), host);

    expect(json).toHaveBeenCalledWith({ code: 40001, msg: '子码校验' });
  });

  it('429 限流（ThrottlerException）→ 文案对齐规范 §十', () => {
    const { host, status, json } = createHost({ id: 'req-4' });
    new GlobalExceptionFilter().catch(new ThrottlerException(), host);

    expect(status).toHaveBeenCalledWith(429);
    expect(json).toHaveBeenCalledWith({ code: 429, msg: '请求过于频繁，请稍后重试', trace_id: 'req-4' });
  });

  it('未接住异常（Error 兜底）→ { code: 500, msg: 服务器内部错误 }，不泄漏内部细节', () => {
    const { host, status, json } = createHost();
    new GlobalExceptionFilter().catch(new Error('Prisma connection refused at localhost:5432'), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({ code: 500, msg: '服务器内部错误' });
  });

  it('抛出的非 Error 值（string 等）→ 同样落 500 兜底', () => {
    const { host, json } = createHost();
    new GlobalExceptionFilter().catch('boom' as unknown as Error, host);

    expect(json).toHaveBeenCalledWith({ code: 500, msg: '服务器内部错误' });
  });

  it('非 HttpException 的 HttpException 子类缺失 message 字段 → 回退 error 再兜底', () => {
    const { host, json } = createHost();
    const exception = new HttpException({ error: 'Bad Request', statusCode: 400 } as Record<string, unknown>, 400);
    new GlobalExceptionFilter().catch(exception, host);

    expect(json).toHaveBeenCalledWith({ code: 400, msg: 'Bad Request' });
  });

  it('响应头已发出（SSE 中途出错）→ 不再改写状态码/错误体', () => {
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const response = { status, json, headersSent: true } as unknown as Response;
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({ method: 'GET', url: '/api/v1/stream', headers: {} }) as unknown as Request,
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;

    new GlobalExceptionFilter().catch(new Error('stream broken'), host);

    expect(status).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
  });
});
