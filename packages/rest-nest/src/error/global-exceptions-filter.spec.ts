import { RestInputError } from '@zhenbei/unilibs-rest';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { ArgumentsHost, BadRequestException, ForbiddenException, HttpStatus, HttpException, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { BusinessException } from './business-exception.ts';
import { GlobalExceptionFilter } from './global-exceptions-filter.ts';

describe('GlobalExceptionFilter', () => {
  function createHost(req: Record<string, unknown> = {}) {
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const response = { status, setHeader: vi.fn(), headersSent: false } as unknown as Response;
    const request = { method: 'GET', url: '/api/v1/demo', headers: {}, ...req } as unknown as Request;
    const host = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;
    return { host, response, status, json };
  }

  it('writes a Problem response with the HTTP status, code and trace', () => {
    const { host, response, json } = createHost({ id: 't1' });
    new GlobalExceptionFilter().catch(new NotFoundException('missing'), host);
    expect(response.setHeader).toHaveBeenCalledWith('Content-Type', 'application/problem+json');
    expect(json.mock.calls[0]?.[0]).toMatchObject({
      status: 404,
      code: 'not_found',
      trace_id: 't1',
      instance: '/api/v1/demo#t1',
      detail: 'missing',
    });
  });

  it('maps protocol errors to HTTP 400 and preserves named application codes', () => {
    const { host, json } = createHost();
    const filter = new GlobalExceptionFilter();
    filter.catch(new RestInputError('Invalid filter'), host);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ status: 400, code: 'bad_request', detail: 'Invalid filter' }));
    filter.catch(new BusinessException('Duplicate', 409, 'resource_exists'), host);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ status: 409, code: 'resource_exists' }));
  });

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns a Problem for an HttpException', () => {
    const { host, status, json } = createHost({ id: 'req-abc-123' });
    new GlobalExceptionFilter().catch(new NotFoundException('用户不存在'), host);

    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ status: 404, code: 'not_found', detail: '用户不存在', trace_id: 'req-abc-123' }));
  });

  it('trace_id 缺席（无 req.id / x-request-id）→ 字段不出现', () => {
    const { host, json } = createHost();
    new GlobalExceptionFilter().catch(new NotFoundException('用户不存在'), host);

    expect(json.mock.calls[0]?.[0]).not.toHaveProperty('trace_id');
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ status: 404, code: 'not_found', detail: '用户不存在' }));
  });

  it('trace_id 回退 x-request-id 头（数组形态取首值）', () => {
    const { host, json } = createHost({ headers: { 'x-request-id': ['hdr-xyz-1'] } });
    new GlobalExceptionFilter().catch(new NotFoundException('用户不存在'), host);

    expect(json).toHaveBeenCalledWith(expect.objectContaining({ status: 404, code: 'not_found', detail: '用户不存在', trace_id: 'hdr-xyz-1' }));
  });

  it('ValidationPipe 的数组 message → 取首要错误', () => {
    const { host, json } = createHost({ id: 'req-1' });
    new GlobalExceptionFilter().catch(new BadRequestException({ message: ['username must be a string', 'password should not be empty'] }), host);

    expect(json).toHaveBeenCalledWith(expect.objectContaining({ status: 400, code: 'bad_request', detail: 'username must be a string', trace_id: 'req-1' }));
  });

  it('Nest 内置对象响应（{statusCode, message, error}）→ code = HTTP 状态值', () => {
    const { host, json } = createHost();
    new GlobalExceptionFilter().catch(new UnauthorizedException('未提供认证令牌'), host);

    expect(json).toHaveBeenCalledWith(expect.objectContaining({ status: 401, code: 'unauthorized', detail: '未提供认证令牌' }));
  });

  it('guard 403（ForbiddenException）→ { code: 403 }', () => {
    const { host, json } = createHost({ id: 'req-2' });
    new GlobalExceptionFilter().catch(new ForbiddenException('权限不足'), host);

    expect(json).toHaveBeenCalledWith(expect.objectContaining({ status: 403, code: 'forbidden', detail: '权限不足', trace_id: 'req-2' }));
  });

  it('maps a retired numeric subcode to the HTTP default', () => {
    const { host, status, json } = createHost({ id: 'req-3' });
    new GlobalExceptionFilter().catch(new BusinessException('capability not enabled: wecom', HttpStatus.CONFLICT, 40901), host);

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ status: 409, code: 'conflict', detail: 'capability not enabled: wecom', trace_id: 'req-3' }));
  });

  it('ignores retired numeric strings', () => {
    const { host, json } = createHost();
    new GlobalExceptionFilter().catch(new BadRequestException({ message: '子码校验', error_code: '40001' }), host);

    expect(json).toHaveBeenCalledWith(expect.objectContaining({ status: 400, code: 'bad_request', detail: '子码校验' }));
  });

  it('429 限流（ThrottlerException）→ 文案对齐规范 §十', () => {
    const { host, status, json } = createHost({ id: 'req-4' });
    new GlobalExceptionFilter().catch(new ThrottlerException(), host);

    expect(status).toHaveBeenCalledWith(429);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ status: 429, code: 'too_many_requests', detail: '请求过于频繁，请稍后重试', trace_id: 'req-4' }));
  });

  it('未接住异常（Error 兜底）→ { code: 500, msg: 服务器内部错误 }，不泄漏内部细节', () => {
    const { host, status, json } = createHost();
    new GlobalExceptionFilter().catch(new Error('Prisma connection refused at localhost:5432'), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ status: 500, code: 'internal', detail: '服务器内部错误' }));
  });

  it('抛出的非 Error 值（string 等）→ 同样落 500 兜底', () => {
    const { host, json } = createHost();
    new GlobalExceptionFilter().catch('boom' as unknown as Error, host);

    expect(json).toHaveBeenCalledWith(expect.objectContaining({ status: 500, code: 'internal', detail: '服务器内部错误' }));
  });

  it('非 HttpException 的 HttpException 子类缺失 message 字段 → 回退 error 再兜底', () => {
    const { host, json } = createHost();
    const exception = new HttpException({ error: 'Bad Request', statusCode: 400 } as Record<string, unknown>, 400);
    new GlobalExceptionFilter().catch(exception, host);

    expect(json).toHaveBeenCalledWith(expect.objectContaining({ status: 400, code: 'bad_request', detail: 'Bad Request' }));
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
