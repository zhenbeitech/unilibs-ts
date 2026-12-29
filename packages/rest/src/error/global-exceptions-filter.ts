import { ExceptionFilter, Catch, ArgumentsHost, HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { isPlainObject } from '@zhenbei/unilibs-ts-base';

/**
 * 统一错误体（规范 REST_API_STANDARD §八）：除 code/msg/trace_id 外无任何冗余字段
 */
interface StandardErrorBody {
  /** HTTP 状态值（int）；业务子码用 5 位形态（HTTP 3 位 + 子码 2 位，如 40901） */
  code: number;
  /** 面向开发者的稳定诊断文本（中文为主、不含堆栈），程序判断只靠 code */
  msg: string;
  /** 请求关联 id（pino requestId / x-request-id），缺席时字段不出现 */
  trace_id?: string;
}

/** 限流文案对齐规范 §十（GlobalErrorCodeConstants.TOO_MANY_REQUESTS） */
const TOO_MANY_REQUESTS_MSG = '请求过于频繁，请稍后重试';
/** 未接住异常的兜底诊断文本：稳定、不含堆栈；细节只进日志（规范 §八.9） */
const INTERNAL_ERROR_MSG = '服务器内部错误';

/** pino-http 的 genReqId 会把 requestId 挂到 req.id（见 app-module.ts LoggerModule 装配） */
type RequestWithTrace = Request & { id?: unknown };

/**
 * 全局异常过滤器 —— 全服务唯一 HTTP 错误出口（规范 REST_API_STANDARD §八）
 *
 * 错误体全局唯一 `{ code, msg, trace_id? }`，覆盖所有异常路径：
 * - HttpException 族（业务异常、guard 401/403、404、429 限流）
 * - 请求体反序列化与 ValidationPipe 的 400
 * - 未接住异常兜底 500
 *
 * - code：默认 = HTTP 状态值（int）；异常响应携带数值业务码时用 5 位业务码
 * - msg：稳定诊断文本；ValidationPipe 的数组 message 取首要错误；非 HttpException 一律兜底
 *   「服务器内部错误」，堆栈/细节只进日志（排障靠日志关联 trace_id）
 * - trace_id：从请求上下文取 pino requestId（或 x-request-id 头），缺席时字段不出现
 *
 * 装配：app-module.ts 以 APP_FILTER 全局注册，旧分散 filter 已收敛合并至此。
 */
@Injectable()
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const traceId = this.resolveTraceId(request);
    const code = this.resolveCode(exception, status);
    const msg = this.resolveMsg(exception);

    this.logError(request, status, code, msg, traceId, exception);

    // 流式响应（SSE 等）中途出错时响应头已发出，无法再改写状态码/错误体，交由连接关闭收尾
    if (response.headersSent) {
      return;
    }

    const body: StandardErrorBody = { code, msg };
    if (traceId) {
      body.trace_id = traceId;
    }
    response.status(status).json(body);
  }

  /**
   * code 落值：默认 HTTP 状态值；异常响应携带数值业务码（5 位形态）时用业务码。
   * 数值或纯数字字符串均接受（兼容 BusinessException 历史 error_code 字符串形态）。
   */
  private resolveCode(exception: unknown, status: number): number {
    if (!(exception instanceof HttpException)) {
      return status;
    }
    const res: unknown = exception.getResponse();
    if (!isPlainObject(res)) {
      return status;
    }
    for (const key of ['code', 'error_code', 'errorCode'] as const) {
      const raw: unknown = res[key];
      if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) {
        return raw;
      }
      if (typeof raw === 'string' && /^\d+$/.test(raw)) {
        return Number(raw);
      }
    }
    return status;
  }

  /**
   * msg 落值：稳定诊断文本、不含堆栈。
   * - ValidationPipe / Nest 内置管道的数组 message：取首要错误
   * - 429 限流（ThrottlerException）：对齐规范 §十 文案
   * - 其余 HttpException：字符串响应直取；对象响应取 message（缺省回退 error / exception.message）
   * - 非 HttpException（未接住异常）：一律「服务器内部错误」，细节进日志
   */
  private resolveMsg(exception: unknown): string {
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
  private logError(request: Request, status: number, code: number, msg: string, traceId: string | undefined, exception: unknown): void {
    const line = `[${request.method}] ${request.originalUrl ?? request.url} -> ${status} code=${code} msg="${msg}"${traceId ? ` trace_id=${traceId}` : ''}`;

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
