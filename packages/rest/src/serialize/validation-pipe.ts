import { BadRequestException, Injectable, ValidationError, ValidationPipe as NestValidationPipe } from '@nestjs/common';
import type { ValidationPipeOptions } from '@nestjs/common';

/**
 * 自定义验证管道
 *
 * @description
 * 基于 Nest 内置 ValidationPipe，保留框架能力并统一错误输出格式。
 * 校验失败按规范取**首要错误**（首个字段的首条约束）作为单条 msg，
 * errors 数组形态不启用（REST_API_STANDARD §八.7）；统一错误体由
 * GlobalExceptionFilter 渲染为 { code, msg, trace_id? }。
 *
 * @example
 * ```typescript
 * app.useGlobalPipes(new ValidationPipe());
 * ```
 */
@Injectable()
export class ValidationPipe extends NestValidationPipe {
  constructor(options: ValidationPipeOptions = {}) {
    super({
      transform: true,
      whitelist: true,
      validateCustomDecorators: true,
      transformOptions: {
        enableImplicitConversion: true,
        ...options.transformOptions,
      },
      ...options,
      exceptionFactory: options.exceptionFactory ?? ((errors: ValidationError[] = []) => new BadRequestException(ValidationPipe.pickPrimaryMessage(errors) ?? '请求参数不正确')),
    });
  }

  /**
   * 取首要错误：深度优先第一个带约束的字段，msg 形如 `username: 用户名不能为空`
   * （定位信息 + 约束文案，单条、稳定、不含堆栈）。
   */
  private static pickPrimaryMessage(errors: ValidationError[], parentPath = ''): string | undefined {
    for (const error of errors) {
      const field = parentPath ? `${parentPath}.${error.property}` : error.property;
      const constraint = error.constraints ? Object.values(error.constraints)[0] : undefined;
      if (typeof constraint === 'string' && constraint.length > 0) {
        return `${field}: ${constraint}`;
      }
      if (error.children?.length) {
        const nested = ValidationPipe.pickPrimaryMessage(error.children, field);
        if (nested) {
          return nested;
        }
      }
    }
    return undefined;
  }
}
