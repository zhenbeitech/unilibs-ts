import { HttpException, HttpStatus } from '@nestjs/common';

/** Named business codes are sent in Problem.code. Numeric legacy inputs use the status mapping. */
export class BusinessException extends HttpException {
  constructor(message: string, status: HttpStatus = HttpStatus.BAD_REQUEST, code?: string | number) {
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
  constructor(message: string, code?: string | number) {
    super(message, HttpStatus.BAD_REQUEST, code);
  }
}

/**
 * 401 Unauthorized
 */
export class UnauthorizedException extends BusinessException {
  constructor(message: string = '未授权访问', code?: string | number) {
    super(message, HttpStatus.UNAUTHORIZED, code);
  }
}

/**
 * 403 Forbidden
 */
export class ForbiddenException extends BusinessException {
  constructor(message: string = '禁止访问', code?: string | number) {
    super(message, HttpStatus.FORBIDDEN, code);
  }
}

/**
 * 404 Not Found
 */
export class NotFoundException extends BusinessException {
  constructor(message: string, code?: string | number) {
    super(message, HttpStatus.NOT_FOUND, code);
  }
}

/**
 * 409 Conflict
 */
export class ConflictException extends BusinessException {
  constructor(message: string, code?: string | number) {
    super(message, HttpStatus.CONFLICT, code);
  }
}

/**
 * 422 Unprocessable Entity
 */
export class UnprocessableEntityException extends BusinessException {
  constructor(message: string, code?: string | number) {
    super(message, HttpStatus.UNPROCESSABLE_ENTITY, code);
  }
}

/**
 * 500 Internal Server Error
 */
export class InternalServerErrorException extends BusinessException {
  constructor(message: string = '服务器内部错误', code?: string | number) {
    super(message, HttpStatus.INTERNAL_SERVER_ERROR, code);
  }
}

/**
 * 503 Service Unavailable
 */
export class ServiceUnavailableException extends BusinessException {
  constructor(message: string = '服务暂时不可用', code?: string | number) {
    super(message, HttpStatus.SERVICE_UNAVAILABLE, code);
  }
}
