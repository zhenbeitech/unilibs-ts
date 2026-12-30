import { PROBLEM_CODES, type Problem, type ProblemFieldError, type ProblemUpstream, type StandardProblemCode } from '@zhenbei/unilibs-rest';
export { PROBLEM_CODES, type Problem, type ProblemFieldError, type ProblemUpstream, type StandardProblemCode };
const STANDARD_CODES: ReadonlySet<string> = new Set<string>(Object.values(PROBLEM_CODES));

/** 是否标准码表内的通用码（业务注册码与未知码恒 false） */
export function isStandardProblemCode(code: string): code is StandardProblemCode {
  return STANDARD_CODES.has(code);
}

/**
 * 是否系统码（正本 §八.10 两级错误模型：系统 5xx 告警值班、业务 4xx 进指标）。
 * 「收录进标准码表」即声明系统码（Go problem 包单一事实源同款口径），故与
 * isStandardProblemCode 同集——两个名字保留各自的调用点语义。
 */
export function isSystemProblemCode(code: string): boolean {
  return STANDARD_CODES.has(code);
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function parseUpstream(raw: unknown): ProblemUpstream | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const entry = raw as Record<string, unknown>;
  const provider = asString(entry['provider']);
  const httpStatus = entry['http_status'];
  if (!provider && typeof httpStatus !== 'number') return undefined;
  return {
    provider: provider || undefined,
    http_status: typeof httpStatus === 'number' ? httpStatus : undefined,
  };
}

function parseFieldErrors(raw: unknown): ProblemFieldError[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const errors: ProblemFieldError[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const entry = item as Record<string, unknown>;
    const pointer = asString(entry['pointer']);
    const code = asString(entry['code']);
    if (!pointer || !code) continue;
    errors.push({ pointer, code, message: asString(entry['message']) });
  }
  return errors.length ? errors : undefined;
}

/**
 * 结构判别式解析错误体：code 为非空 string 且 status 为有限 number 才认。
 * 旧错误体 {code:40901, msg} 的 code 是 number，天然不匹配 → null；其余字段
 * 容错回填（wire 上恒有的 type/title/detail/timestamp/debug 缺席时回空串）。
 *
 * @example
 * ```ts
 * try { ... } catch (error) {
 *   const problem = parseProblem((error as ApiError).payload);
 *   if (problem) throw new ProblemError(problem);
 * }
 * ```
 */
export function parseProblem(raw: unknown): Problem | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const body = raw as Record<string, unknown>;
  const code = body['code'];
  const status = body['status'];
  if (typeof code !== 'string' || code === '') return null;
  if (typeof status !== 'number' || !Number.isFinite(status)) return null;

  const instance = asString(body['instance']);
  const traceId = asString(body['trace_id']);
  return {
    type: asString(body['type']),
    title: asString(body['title']),
    status,
    detail: asString(body['detail']),
    instance: instance || undefined,
    code,
    timestamp: asString(body['timestamp']),
    trace_id: traceId || undefined,
    upstream: parseUpstream(body['upstream']),
    errors: parseFieldErrors(body['errors']),
    debug: asString(body['debug']),
  };
}

/**
 * problem+json 形态的错误（消费方错误拦截器把 ApiError.payload 经 parseProblem
 * 命中后升级为此错误）；message 取 detail || title || code，展示口径交给宿主。
 */
export class ProblemError extends Error {
  status: number;
  code: string;
  problem: Problem;

  constructor(problem: Problem) {
    super(problem.detail || problem.title || problem.code);
    this.name = 'ProblemError';
    this.status = problem.status;
    this.code = problem.code;
    this.problem = problem;
  }
}

/** 是否未认证（401：清 token 硬跳登录页——正本 §八 前端约定；以 code 而非 status 判） */
export function isUnauthorizedProblem(source: Problem | ProblemError): boolean {
  return source.code === PROBLEM_CODES.unauthorized;
}

/** 是否瞬时故障（429/5xx：可退避重试；与 http 包 GET 瞬时重试同口径，按 status 判） */
export function isTransientProblem(source: Problem | ProblemError): boolean {
  return source.status === 429 || source.status >= 500;
}

/** errors[] 按 JSON Pointer 归组（表单回显索引；无字段错误返回空 Map） */
export function fieldErrorsByPointer(source: Problem | ProblemError): Map<string, ProblemFieldError[]> {
  const errors = source instanceof ProblemError ? source.problem.errors : source.errors;
  const grouped = new Map<string, ProblemFieldError[]>();
  for (const error of errors ?? []) {
    const list = grouped.get(error.pointer);
    if (list) {
      list.push(error);
    } else {
      grouped.set(error.pointer, [error]);
    }
  }
  return grouped;
}
