import { describe, expect, it } from 'vitest';

import { BUILTIN_MATERIALS, RESERVED_MATERIALS } from './index.js';

/**
 * 保留物一等化机器可读清单（服务端架构定稿 spec §1.2 防漂移锁）：
 * 保留物料 = manifest.reserved === true 的页面级整页能力黑盒物料。
 * 新增/下线保留物必须显式更新键集断言——家族膨胀先改这里，防无序生长。
 */
describe('RESERVED_MATERIALS 保留物清单', () => {
  it('键集恰为 {product-list, product-detail}', () => {
    expect(RESERVED_MATERIALS.map((m) => m.type).sort()).toEqual(['product-detail', 'product-list']);
  });

  it('与 BUILTIN_MATERIALS 中全部 reserved 物料一一对应（导出即派生，不双写）', () => {
    expect(RESERVED_MATERIALS).toEqual(BUILTIN_MATERIALS.filter((m) => m.reserved));
    expect(RESERVED_MATERIALS.every((m) => m.reserved === true)).toBe(true);
  });
});
