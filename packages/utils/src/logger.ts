/**
 * 通用轻量 logger（@zhenbei/unilibs-utils）
 *
 * @description 纯函数、零依赖、零副作用，供所有 packages/* 与非 console 宿主使用。
 *
 * ⚠ 与 宿主仓 runtime 侧 logger 的边界（后者是 console 运行时重量级方案：
 * 分级枚举、多传输器、缓冲批量上报、性能监控）——两者类型互不兼容，各自独立演进，
 * 禁止把一边复制进另一边：
 * - 底层库 / 少量诊断日志 → 用本文件（createLogger / createCategoryLogger）；
 * - 宿主应用的日志管线（远程上报、日志面板） → 用宿主 runtime 侧的 logger。
 */

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

type DirectLogArgs = [message: string, data?: unknown];
type CategoryLogArgs = [category: string, message: string, data?: unknown];
type LogArgs = DirectLogArgs | CategoryLogArgs;

export interface LoggerOptions {
  enabled?: boolean;
  prefix?: string;
  // Public SDK declarations must also work with an ES-only TypeScript lib.
  sink?: Record<'log' | 'info' | 'warn' | 'error', (message: string, data?: unknown) => void>;
}

interface ResolvedLogPayload {
  category?: string;
  message: string;
  data?: unknown;
}

export interface Logger {
  debug: (...args: LogArgs) => void;
  info: (...args: LogArgs) => void;
  warn: (...args: LogArgs) => void;
  error: (...args: LogArgs) => void;
  isEnabled: () => boolean;
}

export interface CategoryLogger {
  debug: (message: string, data?: unknown) => void;
  info: (message: string, data?: unknown) => void;
  warn: (message: string, data?: unknown) => void;
  error: (message: string, data?: unknown) => void;
}

function resolveLogPayload(args: LogArgs): ResolvedLogPayload {
  const [first, second, third] = args;

  if (typeof second === 'string') {
    return {
      category: first,
      message: second,
      data: third,
    };
  }

  return {
    message: first,
    data: second,
  };
}

function formatMessage(payload: ResolvedLogPayload, prefix: string): string {
  if (!prefix && !payload.category) {
    return payload.message;
  }

  if (!prefix) {
    return `${payload.category} ${payload.message}`;
  }

  return payload.category ? `${prefix} ${payload.category} ${payload.message}` : `${prefix} ${payload.message}`;
}

function writeLog(level: LogLevel, options: Required<LoggerOptions>, ...args: LogArgs): void {
  if (!options.enabled) {
    return;
  }

  const payload = resolveLogPayload(args);
  const message = formatMessage(payload, options.prefix);
  const method = level === 'debug' ? 'log' : level;

  if (payload.data === undefined) {
    options.sink[method](message);
    return;
  }

  options.sink[method](message, payload.data);
}

function isLogger(value: Logger | LoggerOptions): value is Logger {
  return typeof (value as Logger).debug === 'function' && typeof (value as Logger).isEnabled === 'function';
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const resolvedOptions: Required<LoggerOptions> = {
    enabled: options.enabled ?? true,
    prefix: options.prefix ?? '',
    sink: options.sink ?? console,
  };

  return {
    debug: (...args: LogArgs) => writeLog('debug', resolvedOptions, ...args),
    info: (...args: LogArgs) => writeLog('info', resolvedOptions, ...args),
    warn: (...args: LogArgs) => writeLog('warn', resolvedOptions, ...args),
    error: (...args: LogArgs) => writeLog('error', resolvedOptions, ...args),
    isEnabled: () => resolvedOptions.enabled,
  };
}

export function createCategoryLogger(category: string, source: Logger | LoggerOptions = {}): CategoryLogger {
  const logger = isLogger(source) ? source : createLogger(source);

  return {
    debug: (message: string, data?: unknown) => logger.debug(category, message, data),
    info: (message: string, data?: unknown) => logger.info(category, message, data),
    warn: (message: string, data?: unknown) => logger.warn(category, message, data),
    error: (message: string, data?: unknown) => logger.error(category, message, data),
  };
}

/** 默认 logger 实例（prefix=[app]） */
export const logger = createLogger({ prefix: '[app]' });
