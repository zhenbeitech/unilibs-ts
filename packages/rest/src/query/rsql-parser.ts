import { BadRequestException } from '@nestjs/common';
// rsql
import { RSQL_MAX_DEPTH, RSQL_MAX_LENGTH_BYTES, RSQL_MAX_NODES, RSQL_OPERATOR_LABEL, RSQL_TEXT_OPERATORS } from './rsql-types.ts';
import type { RsqlComparison, RsqlNode, RsqlOperator, RsqlWhitelist } from './rsql-types.ts';

/**
 * RSQL 子集解析器（REST_API_STANDARD §四.2）——零第三方依赖的递归下降实现
 *
 * 文法（AND「;」结合紧于 OR「,」）：
 *   orExpr   := andExpr ("," andExpr)*
 *   andExpr  := atom (";" atom)*
 *   atom     := "(" orExpr ")" | comparison
 *   comparison := selector op value
 *   op       := == | != | =in= | =out= | =gt= | =ge= | =lt= | =le=
 *   value    := 引号串 | 裸串（保留字符 ();,=" 与空白须引号包裹）
 *   多值      := =in=/=out= 携带 "(v1,v2,…)"（逗号在值列表内是分隔符、非 OR）
 *   通配      := == 且值恰为 *x* → contains（仅此形态；x* / *x / a*b 一律语法 400）
 *
 * 护栏（超限 → 400 "filter is too complex"）：UTF-8 长度 ≤ 4096 字节、节点 ≤ 100、深度 ≤ 8。
 * 白名单：selector 未登记 / operator 违禁 → 400（msg 携带具体 selector/operator 便于定位）。
 * 语法错误 → 400 "Invalid RSQL filter syntax"（规范 §八.6 固定文案）。
 *
 * 产出为参数化条件结构（RsqlNode），值仅以字符串数据承载、不拼接任何查询文本，
 * 由各资源 adapter 转译为 Prisma where（见 rsql-prisma.ts）。
 */

/** selector 字符集：字母/数字/下划线/点/横线（嵌套路径用点，资源白名单定夺） */
const SELECTOR_CHAR = /[A-Za-z0-9_.-]/;
/** 裸值终止字符：保留字符 + 引号 + 空白；* 仅在 == 通配场景放行 */
const VALUE_TERMINATOR = /[();,="\s]/;

function syntaxError(): BadRequestException {
  return new BadRequestException('Invalid RSQL filter syntax');
}

function tooComplex(): BadRequestException {
  return new BadRequestException('filter is too complex');
}

class RsqlParser {
  private pos = 0;
  private nodeCount = 0;

  constructor(
    private readonly src: string,
    private readonly whitelist: RsqlWhitelist,
  ) {}

  static parse(filter: string, whitelist: RsqlWhitelist): RsqlNode {
    if (Buffer.byteLength(filter, 'utf8') > RSQL_MAX_LENGTH_BYTES) {
      throw tooComplex();
    }
    const parser = new RsqlParser(filter, whitelist);
    const node = parser.parseOr(1);
    if (parser.pos < filter.length) {
      // 顶层残留未消费字符（如多余右括号、裸空白后的内容）
      throw syntaxError();
    }
    return node;
  }

  private parseOr(depth: number): RsqlNode {
    const children: RsqlNode[] = [this.parseAnd(depth)];
    while (this.peek() === ',') {
      this.pos += 1;
      children.push(this.parseAnd(depth));
    }
    return children.length === 1 ? children[0] : { kind: 'or', children };
  }

  private parseAnd(depth: number): RsqlNode {
    const children: RsqlNode[] = [this.parseAtom(depth)];
    while (this.peek() === ';') {
      this.pos += 1;
      children.push(this.parseAtom(depth));
    }
    return children.length === 1 ? children[0] : { kind: 'and', children };
  }

  private parseAtom(depth: number): RsqlNode {
    if (this.peek() === '(') {
      // 深度口径 = 括号嵌套层数（顶层 atom 为 1）：8 层嵌套合法，第 9 层开括号才超限（语料 depth-8-exact/depth-9）
      if (depth > RSQL_MAX_DEPTH) {
        throw tooComplex();
      }
      this.pos += 1;
      const inner = this.parseOr(depth + 1);
      if (this.peek() !== ')') {
        throw syntaxError();
      }
      this.pos += 1;
      return inner;
    }
    return this.parseComparison();
  }

  private parseComparison(): RsqlComparison {
    const selector = this.readSelector();
    const opEntry = RSQL_TEXT_OPERATORS.find((entry) => this.src.startsWith(entry.text, this.pos));
    if (!opEntry) {
      throw syntaxError();
    }
    this.pos += opEntry.text.length;

    let operator: RsqlOperator = opEntry.operator;
    let values: string[];
    if (operator === 'in' || operator === 'out') {
      values = this.peek() === '(' ? this.readMultiValues() : [this.readSimpleValue(false)];
    } else {
      const single = this.readSingleValue(operator);
      operator = single.operator;
      values = single.values;
    }

    this.nodeCount += 1;
    if (this.nodeCount > RSQL_MAX_NODES) {
      throw tooComplex();
    }
    this.assertAllowed(selector, operator);

    return { kind: 'comparison', selector, operator, values };
  }

  /** selector 白名单 + 资源级/字段级算子白名单（§四.2） */
  private assertAllowed(selector: string, operator: RsqlOperator): void {
    const spec = this.whitelist.selectors[selector];
    if (!spec) {
      throw new BadRequestException(`filter 包含未知的筛选字段: ${selector}`);
    }
    if (this.whitelist.operators && !this.whitelist.operators.includes(operator)) {
      throw new BadRequestException(`filter 不支持操作符: ${RSQL_OPERATOR_LABEL[operator]}`);
    }
    if (spec.operators && !spec.operators.includes(operator)) {
      throw new BadRequestException(`filter 字段 ${selector} 不支持操作符: ${RSQL_OPERATOR_LABEL[operator]}`);
    }
  }

  private readSelector(): string {
    const start = this.pos;
    while (this.pos < this.src.length && SELECTOR_CHAR.test(this.src[this.pos])) {
      this.pos += 1;
    }
    if (this.pos === start) {
      throw syntaxError();
    }
    return this.src.slice(start, this.pos);
  }

  /** == 单值：恰为 *x* 时归一为 contains（仅此通配形态） */
  private readSingleValue(operator: Exclude<RsqlOperator, 'contains'>): { operator: RsqlOperator; values: string[] } {
    const raw = this.readSimpleValue(operator === 'eq');
    if (operator === 'eq' && raw.includes('*')) {
      const match = /^\*([^*]+)\*$/.exec(raw);
      if (!match) {
        throw syntaxError();
      }
      return { operator: 'contains', values: [match[1]] };
    }
    return { operator, values: [raw] };
  }

  /** =in= / =out= 的括号多值列表：逗号在此是分隔符、非 OR */
  private readMultiValues(): string[] {
    this.pos += 1; // consume '('
    const values: string[] = [];
    for (;;) {
      values.push(this.readSimpleValue(false));
      const next = this.peek();
      if (next === ',') {
        this.pos += 1;
        continue;
      }
      if (next === ')') {
        this.pos += 1;
        return values;
      }
      throw syntaxError();
    }
  }

  private readSimpleValue(allowWildcard: boolean): string {
    const ch = this.peek();
    if (ch === '"' || ch === "'") {
      return this.readQuotedValue(ch);
    }
    const start = this.pos;
    while (this.pos < this.src.length) {
      const current = this.src[this.pos];
      if (VALUE_TERMINATOR.test(current)) {
        break;
      }
      if (current === '*' && !allowWildcard) {
        break;
      }
      this.pos += 1;
    }
    if (this.pos === start) {
      throw syntaxError();
    }
    return this.src.slice(start, this.pos);
  }

  /** 引号值：不可含同类引号（子集不做转义；需引号字面量另选写法） */
  private readQuotedValue(quote: string): string {
    this.pos += 1; // opening quote
    const start = this.pos;
    while (this.pos < this.src.length && this.src[this.pos] !== quote) {
      this.pos += 1;
    }
    if (this.pos >= this.src.length) {
      throw syntaxError();
    }
    const value = this.src.slice(start, this.pos);
    this.pos += 1; // closing quote
    return value;
  }

  private peek(): string {
    return this.pos < this.src.length ? this.src[this.pos] : '';
  }
}

/**
 * 解析 RSQL filter 为参数化条件树（含复杂度护栏与白名单校验）
 *
 * @param filter    非空白 RSQL 原文（空白由 parsePageQuery 视为未传，不会传到这里）
 * @param whitelist 资源 selector/operator 白名单
 * @throws BadRequestException 语法/护栏/白名单违规一律 400（规范错误体由全局过滤器渲染）
 */
export function parseRsql(filter: string, whitelist: RsqlWhitelist): RsqlNode {
  return RsqlParser.parse(filter, whitelist);
}
