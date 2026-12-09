/**
 * RSQL 子集类型与白名单契约（REST_API_STANDARD §四.2）
 *
 * 支持的算子：==、!=、=in=、=out=、=gt=、=ge=、=lt=、=le=，
 * 以及 `==` 携带 `*x*` 通配值时的 contains 匹配（**仅此通配形态**——
 * `x*`、`*x`、内含 `*` 的值一律语法 400）。
 * 分组括号、AND「;」、OR「,」（AND 结合更紧）。
 */

/** filter 复杂度护栏（超限 → 400 "filter is too complex"） */
export const RSQL_MAX_LENGTH_BYTES = 4096;
export const RSQL_MAX_NODES = 100;
export const RSQL_MAX_DEPTH = 8;

/** 归一化算子：contains 由 == + *x* 归一而来 */
export type RsqlOperator = 'eq' | 'ne' | 'in' | 'out' | 'gt' | 'ge' | 'lt' | 'le' | 'contains';

/** RSQL 文本算子表（按长度降序匹配，避免 == 截断 =in= 等） */
export const RSQL_TEXT_OPERATORS: ReadonlyArray<{ readonly text: string; readonly operator: Exclude<RsqlOperator, 'contains'> }> = [
  { text: '=out=', operator: 'out' },
  { text: '=in=', operator: 'in' },
  { text: '=ge=', operator: 'ge' },
  { text: '=gt=', operator: 'gt' },
  { text: '=le=', operator: 'le' },
  { text: '=lt=', operator: 'lt' },
  { text: '==', operator: 'eq' },
  { text: '!=', operator: 'ne' },
];

/** 算子诊断标签（错误 msg 用） */
export const RSQL_OPERATOR_LABEL: Readonly<Record<RsqlOperator, string>> = {
  eq: '==',
  ne: '!=',
  in: '=in=',
  out: '=out=',
  gt: '=gt=',
  ge: '=ge=',
  lt: '=lt=',
  le: '=le=',
  contains: '==*x*',
};

/** 比较条件：selector + 算子 + 参数化值（值恒为字符串，类型转换是各资源 adapter 的职责） */
export interface RsqlComparison {
  kind: 'comparison';
  selector: string;
  operator: RsqlOperator;
  /** in/out 为多值，其余单值 */
  values: string[];
}

/** AND / OR 分组 */
export interface RsqlGroup {
  kind: 'and' | 'or';
  children: RsqlNode[];
}

export type RsqlNode = RsqlComparison | RsqlGroup;

/** 单 selector 的算子约束（缺省 = 资源级白名单内全部允许） */
export interface RsqlSelectorSpec {
  operators?: readonly RsqlOperator[];
}

/**
 * 资源白名单：selector 必须逐个显式登记（未登记 → 400）；
 * operators 为资源级算子上限（缺省 = 全部 9 种），字段级 operators 可再收紧
 * （如枚举字段通常只允许 == != =in= =out=）。
 */
export interface RsqlWhitelist {
  selectors: Readonly<Record<string, RsqlSelectorSpec>>;
  operators?: readonly RsqlOperator[];
}
