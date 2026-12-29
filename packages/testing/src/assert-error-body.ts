import { isPlainObject } from '@zhenbei/unilibs-ts-base';

/** 规范错误体（REST_API_STANDARD §八）：除 code/msg/trace_id 外无任何字段 */
export interface StandardErrorBody {
  /** HTTP 状态值（int）；业务子码用 5 位形态（HTTP 3 位 + 子码 2 位，如 40901） */
  code: number;
  /** 面向开发者的稳定诊断文本，程序判断只靠 code */
  msg: string;
  /** 请求关联 id，缺席时字段不出现 */
  trace_id?: string;
}

/**
 * 统一错误体形状断言
 *
 * 校验 §八.2 契约：键集 ⊆ {code, msg, trace_id}、code 为正整数、msg 为非空 string、
 * trace_id 出现时为非空 string。违反即抛错。
 */
export function assertStandardErrorBody(value: unknown, label = 'error body'): asserts value is StandardErrorBody {
  if (!isPlainObject(value)) {
    throw new Error(`${label}: 错误体必须是对象`);
  }
  const allowed = ['code', 'msg', 'trace_id'];
  const keys = Object.keys(value);
  const illegal = keys.filter((key) => !allowed.includes(key));
  if (illegal.length > 0) {
    throw new Error(`${label}: 出现契约外字段 ${illegal.join(', ')}（§八.2：除 code/msg/trace_id 外无冗余）`);
  }
  const code = value['code'];
  if (typeof code !== 'number' || !Number.isInteger(code) || code <= 0) {
    throw new Error(`${label}: code 必须是正整数，实际 ${String(code)}`);
  }
  const msg = value['msg'];
  if (typeof msg !== 'string' || msg.length === 0) {
    throw new Error(`${label}: msg 必须是非空 string`);
  }
  const traceId = value['trace_id'];
  if (traceId !== undefined && (typeof traceId !== 'string' || traceId.length === 0)) {
    throw new Error(`${label}: trace_id 出现时必须是非空 string`);
  }
}
