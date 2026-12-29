/**
 * RSQL 查询标准工具（家族后端通用）
 *
 * 后端列表端点已统一为 `q`（关键词）/ `filter`（AND-only RSQL）/ `sort`（`created_at,-name`）
 * / `page`（1-based）/ `size`（默认 20 上限 100）标准参数。
 * 本模块提供构造 `filter` / `sort` 以及 ProTable 分页参数映射的纯函数。
 *
 * @note filter 语义与后端 unilibs `rsqlCondition` 对齐：
 * - AND 子集 + 显式 OR 组：扁平条件以 `;` 连接（AND）；`{or:[...]}` 组内以 `,` 连接（OR），
 *   组与扁平条件/其他组之间仍以 `;` 连接（REST_API_STANDARD §四.2）；
 * - contains 生成 `==*value*` 全包裹通配；**值一律原样透传，不做客户端转义**——
 *   `%`/`_` 由服务端 `escapeLike` 统一转义（LIKE ESCAPE '!'，`!` 是转义符本身、
 *   无法在值中安全表达，已列入下方前端拒绝集），前端再转义会双重转义；
 *   contains 值中无法用后端 RSQL contains 语法安全表达的字符（空格、`;`、`=`、`,`、
 *   `(`、`)`、`<`、`>`、`!`、`"`、`'`、`*`，rsql-parser 2.1.0 实测：引号内嵌通配
 *   `==*"a;b"*` 直接 ParseException）直接 `TypeError` 拒绝，而非产出注入/坏串；
 * - selector / 排序字段由后端白名单校验，本层不做白名单校验。
 */

/** 支持的 RSQL 算子（与后端 unilibs `RsqlOperator` 对齐） */
export type RsqlOp = 'eq' | 'ne' | 'in' | 'out' | 'gt' | 'ge' | 'lt' | 'le' | 'contains';

/** 单个 filter 条件 */
export interface RsqlCondition {
  /** 后端 selector 白名单内的字段名（snake_case，如 `status`、`created_at`） */
  selector: string;
  /** 算子 */
  op: RsqlOp;
  /**
   * 比较值：
   * - `in` / `out` 传数组，生成 `=in=(a,b,c)`；
   * - 其余算子传单值。
   */
  value: string | number | boolean | null | undefined | Array<string | number>;
}

/** OR 组：组内条件以 `,` 连接（OR 语义），组本身参与外层 `;`（AND）连接 */
export interface RsqlOrGroup {
  or: Array<RsqlCondition>;
}

const OP_SYMBOL: Record<RsqlOp, string> = {
  eq: '==',
  ne: '!=',
  in: '=in=',
  out: '=out=',
  gt: '=gt=',
  ge: '=ge=',
  lt: '=lt=',
  le: '=le=',
  contains: '==',
};

/** 无需引号即可安全出现在 RSQL 值中的字符（字母/数字/中文/常用连接符） */
const SAFE_UNQUOTED = /^[\p{L}\p{N}_.@:/-]+$/u;

/**
 * contains 通配值中无法用后端 RSQL contains 语法安全表达的字符（rsql-parser 2.1.0 实测）：
 * 未加引号的通配值中出现这些字符会导致解析失败或被当作语法分割（如 `;` 可注入第二个 AND 条件）；
 * 引号包裹不可用（`==*"a;b"*` 非合法 token）。
 */
const CONTAINS_REJECTED = /[\s;=,()<>!"'*]/;

/**
 * 将单个值格式化为 RSQL 字面量：
 * - 数字 / 布尔原样输出；
 * - 字符串若无保留字符则裸值输出，否则加双引号（含双引号时改用单引号）；
 * - 同时含 `"` 和 `'` 的字符串无法用任何引号表达，抛 `TypeError`（不静默产出坏串）。
 */
function formatRsqlValue(value: string | number | boolean): string {
  if (typeof value === 'string') {
    if (SAFE_UNQUOTED.test(value)) return value;
    if (value.includes('"') && value.includes("'")) {
      throw new TypeError(
        `buildRsqlFilter: value cannot be quoted in RSQL (contains both '"' and "'"): ${value}`,
      );
    }
    const quote = value.includes('"') ? "'" : '"';
    return `${quote}${value}${quote}`;
  }
  return String(value);
}

function isEmptyValue(value: RsqlCondition['value']): boolean {
  if (value === null || value === undefined) return true;
  if (Array.isArray(value)) return value.length === 0;
  return typeof value === 'string' && value === '';
}

function formatCondition(condition: RsqlCondition): string | null {
  const { selector, op } = condition;
  if (!selector) return null;
  if (isEmptyValue(condition.value)) return null;

  if (op === 'in' || op === 'out') {
    const values = (condition.value as Array<string | number>).map(formatRsqlValue).join(',');
    return `${selector}${OP_SYMBOL[op]}(${values})`;
  }

  const raw = condition.value as string | number | boolean;
  if (op === 'contains') {
    // contains 值原样透传：`!`/`%`/`_` 转义由服务端 escapeLike 负责。
    // 无法安全表达的值（可注入 AND 条件 / 导致解析失败）直接 throw，而非产出坏串。
    const value = String(raw);
    if (CONTAINS_REJECTED.test(value)) {
      throw new TypeError(
        `buildRsqlFilter: contains value for "${selector}" cannot be expressed in backend RSQL contains syntax; rejected characters: whitespace ; = , ( ) < > ! " ' *, got: ${value}`,
      );
    }
    return `${selector}==*${value}*`;
  }

  return `${selector}${OP_SYMBOL[op]}${formatRsqlValue(raw)}`;
}

/**
 * 构造 RSQL filter 串（AND 子集 + 显式 OR 组）。
 *
 * @param conditions - 条件数组（扁平条件或 `{or:[...]}` 组）；value 为 null/undefined/''
 *   或空数组（in/out）的条件、以及空组被跳过
 * @returns `status==1;created_at=ge=2026-01-01` 形式的 filter 串；无条件时返回 undefined
 *
 * @example
 * ```ts
 * buildRsqlFilter([
 *   { selector: 'status', op: 'eq', value: 1 },
 *   { selector: 'member_type', op: 'in', value: ['employee', 'guest'] },
 * ]);
 * // 'status==1;member_type=in=(employee,guest)'
 * ```
 */
export function buildRsqlFilter(
  conditions: Array<RsqlCondition | RsqlOrGroup>,
): string | undefined {
  if (!conditions.length) return undefined;
  const parts = conditions
    .map((entry): { text: string; orGroup: boolean } | null => {
      if ('or' in entry) {
        const inner = entry.or
          .map((condition) => formatCondition(condition))
          .filter((part): part is string => part !== null);
        // 空组跳过；单元素组退化为扁平条件；多元素组是外层 AND 的一个部件（含顶层 `,`）
        if (inner.length === 0) return null;
        return inner.length > 1 ? { text: inner.join(','), orGroup: true } : { text: inner[0]!, orGroup: false };
      }
      const text = formatCondition(entry);
      return text === null ? null : { text, orGroup: false };
    })
    .filter((part): part is { text: string; orGroup: boolean } => part !== null);
  if (!parts.length) return undefined;
  if (parts.length === 1) return parts[0]!.text;
  // 多部件 AND 连接时，多元素 OR 组必须括号包裹后再入 `;`（AND 绑定更紧，显式分组
  // 与标准 §四.2 一致）；扁平条件不包裹——`=in=(a,b)` 的 `,` 在自身字面量括号内，无歧义。
  return parts.map((part) => (part.orGroup ? `(${part.text})` : part.text)).join(';');
}

/** buildRsqlSort 的字段输入 */
export interface RsqlSortField {
  /** 排序字段（后端 sort 白名单内的字段名） */
  field: string;
  /** 排序方向，默认 asc */
  order?: 'asc' | 'desc';
}

/**
 * 构造 RSQL sort 串（`a,-b`，`-` 前缀 = desc）。
 *
 * @param fields - 字段对象数组或字段名数组（字符串数组全部按 asc 处理）
 * @returns `created_at,-name` 形式的 sort 串；空输入返回 undefined
 *
 * @example
 * ```ts
 * buildRsqlSort([{ field: 'created_at' }, { field: 'name', order: 'desc' }]);
 * // 'created_at,-name'
 * ```
 */
export function buildRsqlSort(fields: Array<RsqlSortField> | Array<string>): string | undefined {
  if (!fields.length) return undefined;
  const parts = fields
    .map((field) => (typeof field === 'string' ? { field } : field))
    .filter((item) => item.field)
    .map((item) => (item.order === 'desc' ? `-${item.field}` : item.field));
  return parts.length ? parts.join(',') : undefined;
}

/**
 * camelCase → snake_case（ProTable 列 dataIndex → 后端 selector / sort 字段）。
 *
 * 点号路径分段各自转换（`user.name` 保持 `user.name`），已含下划线的段不变。
 *
 * @example
 * ```ts
 * camelToSnake('createdAt');  // 'created_at'
 * camelToSnake('configKey');  // 'config_key'
 * camelToSnake('created_at'); // 'created_at'
 * camelToSnake('user.name');  // 'user.name'
 * ```
 */
export function camelToSnake(field: string): string {
  return field
    .split('.')
    .map((segment) => segment.replace(/([A-Z])/g, '_$1').toLowerCase())
    .join('.');
}

/** ProTable 分页参数（表格状态） */
export interface ProTablePagination {
  current?: number;
  pageSize?: number;
}

/** ProTable 单列排序器状态 */
export interface ProTableSorter {
  field?: string | Array<string>;
  order?: 'ascend' | 'descend' | string;
}

/** 标准列表查询参数（`page` 1-based / `size` / `sort`） */
export interface StandardListParams {
  page: number;
  size: number;
  sort?: string;
}

/**
 * ProTable 表格状态 → 标准列表参数。
 *
 * @param pagination - ProTable pagination（`current` 1-based）
 * @param sorter - ProTable 单列 sorter（`order: 'descend'` → `-field`，'ascend' → `field`；
 *   字段自动 camelCase → snake_case，ProTable dataIndex 直接可用）
 * @returns `{ page, size, sort? }`；sorter 为空/无 order 时省略 sort
 *
 * @example
 * ```ts
 * proTableToStandardParams({ current: 2, pageSize: 20 }, { field: 'createdAt', order: 'descend' });
 * // { page: 2, size: 20, sort: '-created_at' }
 * ```
 */
export function proTableToStandardParams(
  pagination: ProTablePagination,
  sorter?: ProTableSorter,
): StandardListParams {
  const page = pagination.current && pagination.current > 0 ? Math.floor(pagination.current) : 1;
  const size = pagination.pageSize && pagination.pageSize > 0 ? Math.floor(pagination.pageSize) : 20;

  const sorterField = sorter?.field;
  const rawField = Array.isArray(sorterField) ? sorterField.join('.') : sorterField;
  const order = sorter?.order;
  // ProTable 仅在点击排序后才有 order；无 order = 未排序，省略 sort
  const sort =
    rawField && (order === 'descend' || order === 'ascend')
      ? buildRsqlSort([
          { field: camelToSnake(String(rawField)), order: order === 'descend' ? 'desc' : 'asc' },
        ])
      : undefined;

  return sort ? { page, size, sort } : { page, size };
}

/**
 * ProTable request 模式 → 标准列表参数。
 *
 * `request(params, sort)` 的第二参是按列 dataIndex 聚合的排序对象
 * （`{ createdAt: 'descend' }`），本函数将其转为单列 sorter 后委托
 * {@link proTableToStandardParams}（同样做 camelCase → snake_case 映射）。
 *
 * @param pagination - ProTable request 第一参中的分页字段（`current` 1-based）
 * @param sort - ProTable request 第二参（排序对象；无有效排序时传 undefined）
 *
 * @example
 * ```ts
 * proTableRequestToStandardParams({ current: 1, pageSize: 10 }, { createdAt: 'descend' });
 * // { page: 1, size: 10, sort: '-created_at' }
 * ```
 */
export function proTableRequestToStandardParams(
  pagination: ProTablePagination,
  sort?: Record<string, 'ascend' | 'descend' | string | undefined>,
): StandardListParams {
  const entry = Object.entries(sort ?? {}).find(
    ([, order]) => order === 'ascend' || order === 'descend',
  );
  return proTableToStandardParams(pagination, entry ? { field: entry[0], order: entry[1] } : undefined);
}
