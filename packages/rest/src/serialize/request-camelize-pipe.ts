import { PipeTransform, Injectable, ArgumentMetadata } from '@nestjs/common';
import { Logger } from '@nestjs/common';
// utils
import camelcaseKeys from 'camelcase-keys';
import { toPlainObjectRecord } from '@zhenbei/unilibs-ts-base';

/**
 * 请求参数驼峰命名转换管道
 *
 * 功能：
 * - 自动将 snake_case 的请求参数转换为 camelCase
 * - 支持 @Body/@Query/@Param 三种装饰器
 * - 智能处理各种边界情况
 * - 安全失败回退
 *
 * @example
 * ```typescript
 * @Post()
 * async create(@Body() createUserDto: CreateUserDto) {
 *   // createUserDto.user_name → createUserDto.userName
 * }
 * ```
 */
@Injectable()
export class RequestCamelizePipe implements PipeTransform {
  private readonly logger = new Logger(RequestCamelizePipe.name);

  constructor() {}

  /**
   * 转换请求参数为驼峰命名
   *
   * @param value - 原始值
   * @param metadata - 参数元数据
   * @returns 转换后的值
   */
  transform(value: unknown, metadata: ArgumentMetadata): unknown {
    // 只处理 body / query / param 三种类型
    if (!['body', 'query', 'param'].includes(metadata.type)) {
      return value;
    }

    // 跳过空值或非对象值
    if (!value || typeof value !== 'object') {
      return value;
    }

    // 处理 [Object: null prototype] 对象
    if (value && typeof value === 'object' && Object.getPrototypeOf(value) === null) {
      value = toPlainObjectRecord(value);
    }

    try {
      const camelized = camelcaseKeys(value as Record<string, unknown>, { deep: true });
      return camelized;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to transform ${metadata.type} parameters: ${errorMessage}`);
      // 安全回退：返回原始值
      return value;
    }
  }
}
