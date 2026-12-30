import { ExceptionFilter, Catch, ArgumentsHost, HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { isPlainObject } from '@zhenbei/unilibs-base';

import { STATUS_CODES } from 'node:http';
import { PROBLEM_CODES as codes, RestInputError, type Problem } from '@zhenbei/unilibs-rest';

const defaults: Partial<Record<number, string>> = {
  400: codes.badRequest,
  401: codes.unauthorized,
  403: codes.forbidden,
  404: codes.notFound,
  405: codes.methodNotAllowed,
  406: codes.notAcceptable,
  409: codes.conflict,
  422: codes.unsupportedUrl,
  423: codes.locked,
  429: codes.tooManyRequests,
  500: codes.internal,
  501: codes.notImplemented,
  502: codes.upstreamError,
  503: codes.serviceUnavailable,
  504: codes.upstreamTimeout,
};

/** 限流文案对齐规范 §十（GlobalErrorCodeConstants.TOO_MANY_REQUESTS） */
const TOO_MANY_REQUESTS_MSG = '请求过于频繁，请稍后重试';
/** 未接住异常的兜底诊断文本：稳定、不含堆栈；细节只进日志（规范 §八.9） */
const INTERNAL_ERROR_MSG = '服务器内部错误';

/** pino-http 的 genReqId 会把 requestId 挂到 req.id（见 app-module.ts LoggerModule 装配） */
type RequestWithTrace = Request & { id?: unknown };

@Injectable()
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status = exception instanceof HttpException ? exception.getStatus() : exception instanceof RestInputError ? 400 : HttpStatus.INTERNAL_SERVER_ERROR;
    const traceId = this.resolveTraceId(request);
    const code = this.resolveCode(exception, status);
    const msg = this.resolveMsg(exception);

    this.logError(request, status, code, msg, traceId, exception);

    // 流式响应（SSE 等）中途出错时响应头已发出，无法再改写状态码/错误体，交由连接关闭收尾
    if (response.headersSent) {
      return;
    }

    const path = (request.originalUrl ?? request.url).split('?')[0];
    const body: Problem = {
      type: '/errors/' + code,
      title: STATUS_CODES[status] ?? 'Request failed',
      status,
      code,
      detail: msg || STATUS_CODES[status] || INTERNAL_ERROR_MSG,
      timestamp: new Date().toISOString(),
    };
    if (traceId) {
      body.trace_id = traceId;
      body.instance = path + '#' + traceId;
      response.setHeader('X-Trace-Id', traceId);
    }
    response.setHeader('Content-Type', 'application/problem+json');
    response.status(status).json(body);
  }

  private resolveCode(exception: unknown, status: number): string {
    const res = exception instanceof HttpException ? exception.getResponse() : undefined;
    if (isPlainObject(res) && typeof res.code === 'string' && /^[a-z][a-z0-9_]*$/.test(res.code)) return res.code;
    return defaults[status] ?? (status >= 500 ? codes.internal : codes.badRequest);
  }

  /**
   * msg 落值：稳定诊断文本、不含堆栈。
   * - ValidationPipe / Nest 内置管道的数组 message：取首要错误
   * - 429 限流（ThrottlerException）：对齐规范 §十 文案
   * - 其余 HttpException：字符串响应直取；对象响应取 message（缺省回退 error / exception.message）
   * - 非 HttpException（未接住异常）：一律「服务器内部错误」，细节进日志
   */
  private resolveMsg(exception: unknown): string {
    if (exception instanceof RestInputError) return exception.message;
    if (exception instanceof ThrottlerException) {
      return TOO_MANY_REQUESTS_MSG;
    }
    if (exception instanceof HttpException) {
      const res: unknown = exception.getResponse();
      if (typeof res === 'string') {
        return res;
      }
      if (isPlainObject(res)) {
        const message: unknown = res['message'];
        if (Array.isArray(message)) {
          const first = message.find((item) => typeof item === 'string' && item.length > 0) ?? message[0];
          return first !== undefined ? String(first) : exception.message;
        }
        if (typeof message === 'string' && message.length > 0) {
          return message;
        }
        const error: unknown = res['error'];
        if (typeof error === 'string' && error.length > 0) {
          return error;
        }
      }
      return exception.message || INTERNAL_ERROR_MSG;
    }
    return INTERNAL_ERROR_MSG;
  }

  /** trace_id：请求关联 id 从 pino requestId（req.id）取，回退 x-request-id 头；缺席返回 undefined（字段不出现） */
  private resolveTraceId(request: Request): string | undefined {
    const req = request as RequestWithTrace;
    for (const candidate of [req.id, request.headers['x-request-id']]) {
      const value = Array.isArray(candidate) ? candidate[0] : candidate;
      if (typeof value === 'string' && value.length > 0) {
        return value;
      }
      if (typeof value === 'number' && Number.isFinite(value)) {
        return String(value);
      }
    }
    return undefined;
  }

  /** 错误日志：4xx warn、5xx error（带堆栈）；排障靠日志关联 trace_id（规范 §八.9） */
  private logError(request: Request, status: number, code: string, msg: string, traceId: string | undefined, exception: unknown): void {
    const line = `[${request.method}] ${(request.originalUrl ?? request.url).split('?')[0]} -> ${status} code=${code} msg="${msg}"${traceId ? ` trace_id=${traceId}` : ''}`;

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      const detail = exception instanceof Error ? (exception.stack ?? exception.message) : String(exception);
      this.logger.error(`${line} | ${detail}`);
    } else if (status >= HttpStatus.BAD_REQUEST) {
      this.logger.warn(line);
    } else {
      this.logger.log(line);
    }
  }
}
