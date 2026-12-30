/**
 * 应用级错误类型（纯类型，零依赖）
 *
 * 提供 AppError、ValidationError、NetworkError 等错误类
 * UI 处理逻辑（antd 提示、QueryCache 处理等）属于业务应用层，不在此文件中
 */

export class AppError extends Error {
  // 字段显式声明而非 constructor 参数属性（public x 语法）：
  // erasableSyntaxOnly 消费方（tsconfig 开启该选项的宿主）禁用该语法，API 面不变
  code?: string | number;
  statusCode?: number;
  details?: Record<string, unknown>;

  constructor(
    errorMessage: string,
    code?: string | number,
    statusCode?: number,
    details?: Record<string, unknown>
  ) {
    super(errorMessage);
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
    this.name = 'AppError';
  }

  isCode(code: string | number): boolean {
    return this.code === code;
  }

  isAuthError(): boolean {
    return this.statusCode === 401;
  }

  isPermissionError(): boolean {
    return this.statusCode === 403;
  }

  isNotFoundError(): boolean {
    return this.statusCode === 404;
  }

  isValidationError(): boolean {
    return this.statusCode === 400;
  }

  isServerError(): boolean {
    return this.statusCode !== undefined && this.statusCode >= 500;
  }

  isNetworkError(): boolean {
    return this.code === 'NETWORK_ERROR';
  }
}

export class ValidationError extends AppError {
  // 同 ApiError：参数属性改显式字段（erasableSyntaxOnly），API 面不变
  fieldErrors?: Record<string, Array<string>>;

  constructor(errorMessage: string, fieldErrors?: Record<string, Array<string>>) {
    super(errorMessage, 'VALIDATION_ERROR', 400);
    this.fieldErrors = fieldErrors;
    this.name = 'ValidationError';
  }
}

export class NetworkError extends AppError {
  constructor(errorMessage: string = '网络连接失败，请检查网络设置') {
    super(errorMessage, 'NETWORK_ERROR');
    this.name = 'NetworkError';
  }
}
