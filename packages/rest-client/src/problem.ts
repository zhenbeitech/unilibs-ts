/**
 * problem+json 错误契约消费件（RFC 9457，正本 REST_API_STANDARD §八；R6 起单一
 * 错误契约，后端 Go rest/problem、Kotlin unilibs-rest 已落地）。
 *
 * 两维分离：HTTP status 管传输，code（string，snake_case）管业务分类——程序判断
 * 唯一依据，禁止解析 title/detail 文案（文案随语言协商本地化，仅供展示）。
 * 本模块是前端消费侧：解析错误体 → Problem → ProblemError，配标准码表与谓词。
 *
 * 旧错误体（{code:int, msg}）是 R6 退役形态：parseProblem 的判别式（code 必须
 * string）天然不认，迁移中的 TS 后端由消费方过渡处理，本包不做兼容。
 */

/** 下游外部服务错误上下文（upstream 扩展成员；http_status 是第三方原始状态，0=缺席） */
export interface ProblemUpstream {
  provider?: string;
  http_status?: number;
}

/** 字段级校验错误（errors[] 成员）：pointer 为 JSON Pointer（RFC 6901），批量全量收集不 fail-fast */
export interface ProblemFieldError {
  pointer: string;
  code: string;
  message: string;
}

/**
 * problem+json 错误体（wire 形态，属性名即线上 snake_case）。前五成员是 RFC 9457
 * 标准位，其余是本契约扩展位；code/timestamp/debug 恒有值，upstream/errors 按
 * 错误来源可选出现。
 */
export interface Problem {
  /** 问题类型 URI（"/errors/<slug>"，由 code 派生） */
  type: string;
  /** 按类型稳定的短标题（随语言协商本地化） */
  title: string;
  /** HTTP 状态（= 响应状态码） */
  status: number;
  /** 用户可行动提示（随语言协商本地化） */
  detail: string;
  /** 本次错误出现实例（约定 路径#trace_id） */
  instance?: string;
  /** 业务错误码，程序判断唯一依据；标准码表之外的值是服务注册的业务码 */
  code: string;
  /** 错误发生时刻（ISO 8601 UTC） */
  timestamp: string;
  /** 与访问日志同 id，可对账；响应另带 X-Trace-Id 头 */
  trace_id?: string;
  upstream?: ProblemUpstream;
  errors?: ProblemFieldError[];
  /** 原始技术文案（不翻译；排障对账用） */
  debug: string;
}

/** 标准码表（正本 §八.10：与资源无关的通用码 22 值，与 Go rest/problem 码表逐字一致；业务码由各服务装配期注册，不入库） */
export const PROBLEM_CODES = {
  badRequest: 'bad_request',
  unsupportedUrl: 'unsupported_url',
  unauthorized: 'unauthorized',
  forbidden: 'forbidden',
  notFound: 'not_found',
  methodNotAllowed: 'method_not_allowed',
  conflict: 'conflict',
  locked: 'locked',
  tooManyRequests: 'too_many_requests',
  notAcceptable: 'not_acceptable',
  internal: 'internal',
  notImplemented: 'not_implemented',
  serviceUnavailable: 'service_unavailable',
  skeletonNotWired: 'skeleton_not_wired',
  paramMissing: 'param_missing',
  upstreamNotFound: 'upstream_not_found',
  upstreamAuthRequired: 'upstream_auth_required',
  upstreamAntiBot: 'upstream_anti_bot',
  upstreamRateLimited: 'upstream_rate_limited',
  upstreamTimeout: 'upstream_timeout',
  upstreamUnavailable: 'upstream_unavailable',
  upstreamError: 'upstream_error',
} as const;

export type StandardProblemCode = (typeof PROBLEM_CODES)[keyof typeof PROBLEM_CODES];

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
