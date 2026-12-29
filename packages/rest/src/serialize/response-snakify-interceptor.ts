import { Injectable, NestInterceptor, ExecutionContext, CallHandler } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
// interceptors
import { IgnoredPropertyName } from './custom-interceptor-ignore.ts';
// utils
import { transformBigIntToString } from '@zhenbei/unilibs-ts-base';
import { instanceToPlain } from 'class-transformer';
import snakecaseKeys from 'snakecase-keys';

/**
 * HTTP 响应蛇形命名转换拦截器
 *
 * 功能：
 * - 将响应数据从 camelCase 转换为 snake_case
 * - 处理 BigInt 类型转换
 * - 支持流式响应（SSE）的豁免
 * - 记录处理时间（可选）
 */
@Injectable()
export class ResponseSnakifyInterceptor implements NestInterceptor {
  private readonly logger = new Logger(ResponseSnakifyInterceptor.name);

  constructor() {}

  /**
   * 拦截响应并转换格式
   *
   * @param context - 执行上下文
   * @param next - 下一个处理器
   * @returns 转换后的响应数据
   */
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest();
    const handler = context.getHandler();
    const isIgnored = (handler as unknown as Record<symbol, unknown>)?.[IgnoredPropertyName];

    // 快速路径：流式响应豁免
    if (isIgnored && request.body?.stream) {
      return next.handle();
    }

    const startTime = Date.now();

    return next.handle().pipe(
      map((data) => {
        // null/undefined 直接返回，不进行转换
        if (data === null || data === undefined) {
          return data;
        }

        // 转换 BigInt 为 String（避免JSON序列化问题）
        const safeData = transformBigIntToString(data);

        // 转换为 snake_case 格式
        let transformedData: unknown;
        try {
          const plainData = instanceToPlain(safeData);
          transformedData = snakecaseKeys(plainData);
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          const errorStack = error instanceof Error ? error.stack : undefined;
          this.logger.error(`Failed to transform response data: ${errorMessage}`, errorStack);
          // 转换失败时返回原始数据
          transformedData = safeData;
        }

        // 性能监控（可选）
        const processingTime = Date.now() - startTime;
        if (processingTime > 100) {
          this.logger.warn(`Slow response: ${request.method} ${request.originalUrl} took ${processingTime}ms`);
        }

        return transformedData;
      }),
    );
  }
}
