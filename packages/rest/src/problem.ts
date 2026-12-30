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
  debug?: string;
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
