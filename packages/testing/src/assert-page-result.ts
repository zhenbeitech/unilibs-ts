import { isPlainObject } from '@zhenbei/unilibs-ts-base';
import type { PageResult } from '@zhenbei/unilibs-ts-rest';

/**
 * 分页信封形状断言（REST 分页契约 `PagesTest` 的 TS 对位物）
 *
 * 校验 §四.4 / §六.2 契约：`{data, pagination{total,size,current,pages}}`、
 * `pages = ⌈total/size⌉`、`current ≥ 1`；违反即抛错。
 * 供消费方在自己的测试里锁定信封形状，防实现漂移。
 */
export function assertPageResultEnvelope(value: unknown, label = 'page result'): asserts value is PageResult<unknown> {
  if (!isPlainObject(value)) {
    throw new Error(`${label}: 信封必须是对象`);
  }
  if (!Array.isArray(value['data'])) {
    throw new Error(`${label}: data 必须是数组（§六.4：集合恒为数组，不出 null）`);
  }
  const pagination = value['pagination'];
  if (!isPlainObject(pagination)) {
    throw new Error(`${label}: pagination 必须是对象`);
  }
  const total = pagination['total'];
  const size = pagination['size'];
  const current = pagination['current'];
  const pages = pagination['pages'];
  for (const [key, val] of [
    ['total', total],
    ['size', size],
    ['current', current],
    ['pages', pages],
  ] as const) {
    if (typeof val !== 'number' || !Number.isInteger(val) || val < 0) {
      throw new Error(`${label}: pagination.${key} 必须是非负整数，实际 ${String(val)}`);
    }
  }
  const expectedPages = (size as number) >= 1 ? Math.ceil((total as number) / (size as number)) : 0;
  if (pages !== expectedPages) {
    throw new Error(`${label}: pages 必须为 ⌈total/size⌉=${expectedPages}，实际 ${String(pages)}`);
  }
  if ((current as number) < 1) {
    throw new Error(`${label}: current 为 1-based，实际 ${String(current)}`);
  }
  const extraKeys = Object.keys(pagination).filter((key) => !['total', 'size', 'current', 'pages'].includes(key));
  if (extraKeys.length > 0) {
    throw new Error(`${label}: pagination 出现契约外字段 ${extraKeys.join(', ')}（§十三：has_next_page 等派生字段不采用）`);
  }
}
