/**
 * 定制返回信息
 */
export interface CustomHttpError {
  traceId?: string;

  // 是否有错误
  hasError?: boolean;

  // 错误码，外部使用
  code?: string;

  // 消息，外部使用
  message: string;

  // 返回 status
  httpStatusCode?: number;

  errorCode?: string;

  // 系统错误消息，供 debug 使用
  errorMessage?: string;

  // 错误详细信息（开发环境）
  details?: unknown;

  // 请求方法（开发环境）
  method?: string;

  // 堆栈信息（开发环境）
  stack?: string;

  // 处理时间
  timestamp?: string;

  // 当前路径
  path?: string;
}
