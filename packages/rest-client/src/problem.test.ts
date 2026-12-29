import { describe, expect, it } from 'vitest';

import {
  PROBLEM_CODES,
  ProblemError,
  fieldErrorsByPointer,
  isStandardProblemCode,
  isSystemProblemCode,
  isTransientProblem,
  isUnauthorizedProblem,
  parseProblem,
} from './problem.js';

/** 码表契约锚点：与 Go rest/problem 常量表逐字一致的 22 值（改此表必须四栈同批） */
const EXPECTED_STANDARD_CODES = [
  'bad_request',
  'unsupported_url',
  'unauthorized',
  'forbidden',
  'not_found',
  'method_not_allowed',
  'conflict',
  'locked',
  'too_many_requests',
  'not_acceptable',
  'internal',
  'not_implemented',
  'service_unavailable',
  'skeleton_not_wired',
  'param_missing',
  'upstream_not_found',
  'upstream_auth_required',
  'upstream_anti_bot',
  'upstream_rate_limited',
  'upstream_timeout',
  'upstream_unavailable',
  'upstream_error',
] as const;

/** Go rest/problem 出网形态样例（全扩展成员在场） */
const FULL_PROBLEM_BODY = {
  type: '/errors/guest-id-card-invalid',
  title: '参数错误',
  status: 400,
  detail: '请检查证件号格式',
  instance: '/api/v1/enterprise/guests#7f3a2b',
  code: 'guest_id_card_invalid',
  timestamp: '2026-10-28T08:00:00Z',
  trace_id: '7f3a2b',
  upstream: { provider: 'partner:detail', http_status: 422 },
  errors: [
    { pointer: '/guests/0/id_card', code: 'pattern', message: '证件号格式不正确' },
    { pointer: '/guests/0/name', code: 'required', message: '必填' },
    { pointer: '/guests/0/id_card', code: 'length', message: '长度超限' },
  ],
  debug: 'Validation failed: id_card pattern mismatch',
} as const;

describe('标准码表', () => {
  it('22 值与 Go rest/problem 码表逐字一致', () => {
    expect(Object.values(PROBLEM_CODES).sort()).toEqual([...EXPECTED_STANDARD_CODES].sort());
    expect(Object.values(PROBLEM_CODES)).toHaveLength(22);
  });

  it('isStandardProblemCode：标准码命中，业务码/未知码不命中', () => {
    expect(isStandardProblemCode(PROBLEM_CODES.badRequest)).toBe(true);
    expect(isStandardProblemCode(PROBLEM_CODES.upstreamError)).toBe(true);
    expect(isStandardProblemCode('capability_disabled')).toBe(false);
    expect(isStandardProblemCode('')).toBe(false);
  });

  it('isSystemProblemCode 与标准码表同集（收录即声明系统码，Go 单一事实源同款）', () => {
    for (const code of EXPECTED_STANDARD_CODES) {
      expect(isSystemProblemCode(code)).toBe(true);
    }
    expect(isSystemProblemCode('guest_id_card_invalid')).toBe(false);
  });
});

describe('parseProblem', () => {
  it('接受全成员在场的 problem+json 并原样保形', () => {
    const problem = parseProblem(FULL_PROBLEM_BODY);
    expect(problem).not.toBeNull();
    expect(problem!.code).toBe('guest_id_card_invalid');
    expect(problem!.status).toBe(400);
    expect(problem!.upstream).toEqual({ provider: 'partner:detail', http_status: 422 });
    expect(problem!.errors).toHaveLength(3);
    expect(problem!.trace_id).toBe('7f3a2b');
    expect(problem!.debug).toBe('Validation failed: id_card pattern mismatch');
  });

  it('扩展成员缺席时产出 undefined 位、恒有字段缺席容错回空串', () => {
    const problem = parseProblem({ code: 'conflict', status: 409 });
    expect(problem).toEqual({
      type: '',
      title: '',
      status: 409,
      detail: '',
      instance: undefined,
      code: 'conflict',
      timestamp: '',
      trace_id: undefined,
      upstream: undefined,
      errors: undefined,
      debug: '',
    });
  });

  it('拒绝旧错误体 {code:int, msg}（R6 退役形态：code 必须 string）', () => {
    expect(parseProblem({ code: 40901, msg: '凭据无效', trace_id: 'req-7f3a2b' })).toBeNull();
    expect(parseProblem({ code: 400, msg: '参数错误' })).toBeNull();
  });

  it('拒绝非对象与缺判别字段的载荷', () => {
    expect(parseProblem(null)).toBeNull();
    expect(parseProblem(undefined)).toBeNull();
    expect(parseProblem('bad_request')).toBeNull();
    expect(parseProblem([{ code: 'bad_request' }])).toBeNull();
    expect(parseProblem({ code: 'bad_request' })).toBeNull(); // 缺 status
    expect(parseProblem({ status: 400 })).toBeNull(); // 缺 code
    expect(parseProblem({ code: '', status: 400 })).toBeNull(); // 空 code
  });

  it('errors 数组中的畸形条目被剔除', () => {
    const problem = parseProblem({
      code: 'bad_request',
      status: 400,
      errors: [{ pointer: '/a', code: 'required', message: '必填' }, { pointer: 1, code: 'x' }, null],
    });
    expect(problem!.errors).toHaveLength(1);
    expect(problem!.errors![0]).toEqual({ pointer: '/a', code: 'required', message: '必填' });
  });
});

describe('ProblemError', () => {
  it('message 取值链 detail → title → code，携带 status/code/problem', () => {
    const problem = parseProblem(FULL_PROBLEM_BODY)!;
    const error = new ProblemError(problem);
    expect(error.message).toBe('请检查证件号格式');
    expect(error.name).toBe('ProblemError');
    expect(error.status).toBe(400);
    expect(error.code).toBe('guest_id_card_invalid');
    expect(error.problem).toBe(problem);
  });

  it('detail 空时回退 title', () => {
    const problem = parseProblem({ code: 'locked', status: 423, title: '并发冲突', detail: '' })!;
    expect(new ProblemError(problem).message).toBe('并发冲突');
  });

  it('title/detail 均空时回退 code', () => {
    const problem = parseProblem({ code: 'conflict', status: 409 })!;
    expect(new ProblemError(problem).message).toBe('conflict');
  });
});

describe('谓词', () => {
  it('isUnauthorizedProblem：code 为准（Problem 与 ProblemError 双形态）', () => {
    const problem = parseProblem({ code: 'unauthorized', status: 401 })!;
    expect(isUnauthorizedProblem(problem)).toBe(true);
    expect(isUnauthorizedProblem(new ProblemError(problem))).toBe(true);
    expect(isUnauthorizedProblem(parseProblem({ code: 'forbidden', status: 403 })!)).toBe(false);
  });

  it('isTransientProblem：429/5xx 可重试，4xx 不可', () => {
    for (const status of [429, 500, 502, 503, 504]) {
      expect(isTransientProblem(parseProblem({ code: 'internal', status })!)).toBe(true);
    }
    for (const status of [400, 401, 403, 404, 409, 423]) {
      expect(isTransientProblem(parseProblem({ code: 'bad_request', status })!)).toBe(false);
    }
    expect(isTransientProblem(new ProblemError(parseProblem({ code: 'service_unavailable', status: 503 })!))).toBe(true);
  });
});

describe('fieldErrorsByPointer', () => {
  it('按 JSON Pointer 归组（同 pointer 多错误并列，表单回显索引）', () => {
    const problem = parseProblem(FULL_PROBLEM_BODY)!;
    const grouped = fieldErrorsByPointer(problem);
    expect(grouped.get('/guests/0/id_card')).toHaveLength(2);
    expect(grouped.get('/guests/0/name')).toEqual([{ pointer: '/guests/0/name', code: 'required', message: '必填' }]);
    expect(grouped.size).toBe(2);
  });

  it('无字段错误返回空 Map；ProblemError 形态同样可读', () => {
    expect(fieldErrorsByPointer(parseProblem({ code: 'conflict', status: 409 })!).size).toBe(0);
    const error = new ProblemError(parseProblem({ code: 'bad_request', status: 400 })!);
    expect(fieldErrorsByPointer(error).size).toBe(0);
  });
});
