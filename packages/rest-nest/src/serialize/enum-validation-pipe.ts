import { BadRequestException, Injectable, PipeTransform, ArgumentMetadata } from '@nestjs/common';
import { isDefined } from 'class-validator';

/**
 * 枚举验证管道配置选项
 */
export interface EnumValidationPipeOptions {
  /** 是否区分大小写（默认：false） */
  caseSensitive?: boolean;
  /** 自定义错误消息 */
  errorMessage?: string;
  /** 是否为可选参数（默认：false） */
  optional?: boolean;
}

/**
 * 枚举验证管道
 *
 * 用于验证路由参数、查询参数或请求体中的枚举值
 * 自动将字符串转换为枚举类型，提供友好的错误提示
 *
 * @example
 * ```typescript
 * enum Status {
 *   ACTIVE = 'active',
 *   INACTIVE = 'inactive',
 * }
 *
 * @Get('iamUsers/:status')
 * async findByStatus(@Param('status', EnumValidationPipe(Status)) status: Status) {
 *   // status 已验证并转换为 Status 枚举
 * }
 *
 * @Post()
 * async create(@Body('status', EnumValidationPipe(Status)) status: Status) {
 *   // 自动验证并转换
 * }
 * ```
 */
@Injectable()
export class EnumValidationPipe<T extends Record<string, unknown>> implements PipeTransform<string, T[keyof T]> {
  private readonly enumValues: Array<T[keyof T]>;
  private readonly caseSensitive: boolean;
  private readonly optional: boolean;
  private readonly customErrorMessage: string | undefined;

  constructor(enumEntity: T, options: EnumValidationPipeOptions = {}) {
    // 提取枚举的所有值
    this.enumValues = Object.values(enumEntity) as Array<T[keyof T]>;
    this.caseSensitive = options.caseSensitive ?? false;
    this.optional = options.optional ?? false;
    this.customErrorMessage = options.errorMessage;
  }

  /**
   * 转换并验证枚举值
   *
   * @param value - 原始输入值
   * @param metadata - 参数元数据
   * @returns 验证后的枚举值
   * @throws BadRequestException - 当值无效时
   */
  transform(value: string, _metadata: ArgumentMetadata): T[keyof T] {
    // 处理可选参数
    if (this.optional && !isDefined(value)) {
      return value as T[keyof T];
    }

    // 处理空值
    if (!isDefined(value)) {
      throw this.createError('值不能为空', value);
    }

    // 转换为字符串（处理数字类型枚举）
    const stringValue = String(value);

    // 查找匹配的枚举值
    let enumValue: T[keyof T] | undefined;

    if (this.caseSensitive) {
      // 区分大小写匹配
      enumValue = this.enumValues.find((enumVal) => String(enumVal) === stringValue);
    } else {
      // 不区分大小写匹配
      enumValue = this.enumValues.find((enumVal) => String(enumVal).toLowerCase() === stringValue.toLowerCase());
    }

    // 验证成功
    if (enumValue !== undefined) {
      return enumValue;
    }

    // 验证失败，生成友好的错误消息
    const validValues = this.enumValues.map((v) => `"${v}"`).join(', ');
    const message = this.customErrorMessage || `无效的枚举值 "${value}"，有效值: ${validValues}`;

    throw this.createError(message, value);
  }

  /**
   * 创建错误异常
   *
   * @param message - 错误消息
   * @param value - 原始输入值
   * @returns BadRequestException
   */
  private createError(message: string, value: string): BadRequestException {
    return new BadRequestException({
      statusCode: 400,
      message,
      receivedValue: value,
      validValues: this.enumValues,
    });
  }
}

/**
 * 便捷的枚举验证管道工厂函数
 *
 * @example
 * ```typescript
 * enum UserRole {
 *   ADMIN = 'admin',
 *   USER = 'user',
 * }
 *
 * @Get('iamUsers/:role')
 * async findByRole(@Param('role', validateEnum(UserRole)) role: UserRole) {
 *   // ...
 * }
 * ```
 */
export const validateEnum = <T extends Record<string, unknown>>(enumEntity: T, options?: EnumValidationPipeOptions): EnumValidationPipe<T> => {
  return new EnumValidationPipe(enumEntity, options);
};
