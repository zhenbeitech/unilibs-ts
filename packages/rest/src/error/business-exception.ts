import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * 业务异常基类
 *
 * 用于抛出业务逻辑错误，由 GlobalExceptionFilter 统一渲染为
 * { code, msg, trace_id? }（REST_API_STANDARD §八）。
 *
 * code 落值：默认 = HTTP 状态值（3 位）；表达不出业务语义时才升
 * **5 位形态**（HTTP 3 位 + 业务子码 2 位，先例 40901 = 409 + 01）。
 *
 * @example
 * ```typescript
 * throw new BusinessException('手机号格式非法', HttpStatus.BAD_REQUEST);          // code=400
 * throw new BusinessException('capability not enabled: wecom', HttpStatus.CONFLICT, 40901); // code=40901
 * throw new NotFoundException('用户不存在');
 * ```
 */
export class BusinessException extends HttpException {
  constructor(message: string, status: HttpStatus = HttpStatus.BAD_REQUEST, code?: number) {
    super(
      {
        code: code ?? status,
        message,
      },
      status,
    );
  }
}

/**
 * 400 Bad Request
 */
export class BadRequestException extends BusinessException {
  constructor(message: string, code?: number) {
    super(message, HttpStatus.BAD_REQUEST, code);
  }
}

/**
 * 401 Unauthorized
 */
export class UnauthorizedException extends BusinessException {
  constructor(message: string = '未授权访问', code?: number) {
    super(message, HttpStatus.UNAUTHORIZED, code);
  }
}

/**
 * 403 Forbidden
 */
export class ForbiddenException extends BusinessException {
  constructor(message: string = '禁止访问', code?: number) {
    super(message, HttpStatus.FORBIDDEN, code);
  }
}

/**
 * 404 Not Found
 */
export class NotFoundException extends BusinessException {
  constructor(message: string, code?: number) {
    super(message, HttpStatus.NOT_FOUND, code);
  }
}

/**
 * 409 Conflict
 */
export class ConflictException extends BusinessException {
  constructor(message: string, code?: number) {
    super(message, HttpStatus.CONFLICT, code);
  }
}

/**
 * 422 Unprocessable Entity
 */
export class UnprocessableEntityException extends BusinessException {
  constructor(message: string, code?: number) {
    super(message, HttpStatus.UNPROCESSABLE_ENTITY, code);
  }
}

/**
 * 500 Internal Server Error
 */
export class InternalServerErrorException extends BusinessException {
  constructor(message: string = '服务器内部错误', code?: number) {
    super(message, HttpStatus.INTERNAL_SERVER_ERROR, code);
  }
}

/**
 * 503 Service Unavailable
 */
export class ServiceUnavailableException extends BusinessException {
  constructor(message: string = '服务暂时不可用', code?: number) {
    super(message, HttpStatus.SERVICE_UNAVAILABLE, code);
  }
}
