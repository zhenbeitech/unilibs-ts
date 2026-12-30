import { BadRequestException } from '@nestjs/common';
// rsql
import type { RsqlComparison, RsqlNode } from '@zhenbei/unilibs-rest';

/**
 * RSQL → Prisma where 转译：每资源 adapter 接入模式（REST_API_STANDARD §四.2）
 *
 * 解析器产出参数化条件树；本模块把树编译为指定资源的 Prisma `where` 片段。
 * **禁止**把未白名单化的字段/值直接拼接 SQL——值只经 mapper 以参数形式进 where。
 *
 * 接入模式（每资源一个 adapter，参照 `CustomerRsqlFilterAdapter`）：
 *
 * ```typescript
 * const customerAdapter: RsqlPrismaAdapter = {
 *   fields: {
 *     // 枚举/字符串等值
 *     status: (cmp) => ({ status: cmp.values[0] }),
 *     // contains（由 ==*x* 归一而来；需要大小写不敏感时自行加 mode）
 *     name: (cmp) => (cmp.operator === 'contains' ? { name: { contains: cmp.values[0] } } : { name: cmp.values[0] }),
 *     // 多值
 *     level: (cmp) => ({ level: { [cmp.operator === 'in' ? 'in' : 'notIn']: cmp.values } }),
 *     // 数值：字符串转数值是 mapper 的职责
 *     amount: (cmp) => ({ amount: { [cmp.operator]: Number(cmp.values[0]) } }),
 *   },
 * };
 * // where = rsqlToPrismaWhere(parseRsql(filter, whitelist), customerAdapter)
 * ```
 *
 * 多值比较（in/out）到 Prisma 的映射约定：`=in=` → `{ in: values }`、`=out=` → `{ notIn: values }`
 * （mapper 自行选择键名，集合类字段可直接展开）。
 */

/** 单字段的转译函数：返回该 selector 的 where 片段；返回 undefined 表示资源层放弃此条件（空片段） */
export type RsqlFieldMapper = (comparison: RsqlComparison) => Record<string, unknown> | undefined;

/** 每资源 adapter：selector → mapper（未登记 selector 在解析期已被白名单拦截，此处是双保险） */
export interface RsqlPrismaAdapter {
  readonly fields: Readonly<Record<string, RsqlFieldMapper>>;
}

/**
 * 把 RSQL 条件树编译为 Prisma where：
 * and → `{ AND: [...] }`、or → `{ OR: [...] }`（单子节点直接透传，不包一层）；
 * 比较条件经 adapter 的字段 mapper 转译。
 */
export function rsqlToPrismaWhere(node: RsqlNode, adapter: RsqlPrismaAdapter): Record<string, unknown> {
  if (node.kind === 'comparison') {
    const mapper = adapter.fields[node.selector];
    if (!mapper) {
      throw new BadRequestException(`filter 包含未知的筛选字段: ${node.selector}`);
    }
    const fragment = mapper(node);
    return fragment ?? {};
  }
  const children = node.children.map((child) => rsqlToPrismaWhere(child, adapter));
  if (children.length === 1) {
    return children[0];
  }
  return node.kind === 'and' ? { AND: children } : { OR: children };
}
