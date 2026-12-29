import { describe, expect, it } from 'vitest';

import { compilePropsValidator } from '../validator.js';
import { productDetailDefaultProps, productDetailManifest } from './product-detail.js';
import { BUILTIN_MATERIALS } from './index.js';

/**
 * product-detail 保留物料 props 契约（spec §2 字段表，封闭世界）：
 * 保留物家族第二个成员（首个 product-list）——实例走路由 query（ctx.params.product_uuid），
 * 数据面走类型化端点。与后端 SEMANTIC 层逐字段同构——段可缺省（缺省=默认值），
 * 段内字段白名单，未知键拒绝，无必填段（纯展示型，四开关+空态文案全可缺省）。
 */

const validate = compilePropsValidator(productDetailManifest.type, productDetailManifest.propsSchema);

describe('product-detail 物料注册', () => {
  it('已注册进 BUILTIN_MATERIALS，叶子物料与 product-list 同组（business、无 children）', () => {
    const manifest = BUILTIN_MATERIALS.find((m) => m.type === 'product-detail');
    expect(manifest).toBe(productDetailManifest);
    expect(productDetailManifest.name).toBe('产品详情');
    expect(productDetailManifest.category).toBe('business');
    expect(productDetailManifest.capabilities.children).toBe(false);
  });

  it('productDetailDefaultProps 自身通过 propsSchema（= scaffold 落画布即合法）', () => {
    expect(validate(productDetailDefaultProps).ok).toBe(true);
    expect(productDetailManifest.editor?.scaffold).toEqual({ type: 'product-detail', props: productDetailDefaultProps });
  });

  it('defaultProps 覆盖字段表全部缺省值（四开关全 true + 空态「暂无产品」）', () => {
    expect(productDetailDefaultProps).toEqual({
      gallery: { enabled: true },
      showPrice: true,
      showSummary: true,
      showDetail: true,
      emptyState: { text: '暂无产品' },
    });
  });
});

describe('product-detail propsSchema 校验', () => {
  it('完整合法 props 通过', () => {
    const props = {
      gallery: { enabled: false },
      showPrice: false,
      showSummary: false,
      showDetail: false,
      emptyState: { text: '客官稍等' },
    };
    expect(validate(props).ok).toBe(true);
  });

  it('段可缺省：全空对象即合法（缺省=默认值）', () => {
    expect(validate({}).ok).toBe(true);
    expect(validate({ gallery: {}, emptyState: {} }).ok).toBe(true);
  });

  it('顶层未知键拒绝', () => {
    expect(validate({ showPrice: true, priceVisible: true }).ok).toBe(false);
  });

  it('段内未知键拒绝（白名单封闭世界）', () => {
    expect(validate({ gallery: { enabled: true, autoplay: true } }).ok).toBe(false);
    expect(validate({ emptyState: { text: 'x', icon: 'y' } }).ok).toBe(false);
  });

  it('越界拒绝：emptyState.text ≤64', () => {
    expect(validate({ emptyState: { text: 'x'.repeat(65) } }).ok).toBe(false);
    expect(validate({ emptyState: { text: 'x'.repeat(64) } }).ok).toBe(true);
  });

  it('类型不符拒绝：开关非布尔 / gallery.enabled 非布尔 / emptyState.text 非字符串', () => {
    expect(validate({ showPrice: 'yes' }).ok).toBe(false);
    expect(validate({ gallery: { enabled: 'on' } }).ok).toBe(false);
    expect(validate({ emptyState: { text: 42 } }).ok).toBe(false);
  });
});

describe('product-detail uiSchema（Inspector 编辑面）', () => {
  const uiSchema = productDetailManifest.uiSchema ?? [];

  /** propsSchema 沿点分路径下钻取叶子 schema */
  function schemaAt(path: string): Record<string, unknown> | undefined {
    let cursor: unknown = productDetailManifest.propsSchema;
    for (const segment of path.split('.')) {
      const properties = (cursor as { properties?: Record<string, unknown> } | undefined)?.properties;
      cursor = properties?.[segment];
    }
    return cursor as Record<string, unknown> | undefined;
  }

  /** defaultProps 沿点分路径取缺省值（兼容顶层标量字段 showPrice 等） */
  function defaultPropsAt(path: string): unknown {
    let cursor: unknown = productDetailDefaultProps;
    for (const segment of path.split('.')) {
      if (cursor === null || typeof cursor !== 'object') return undefined;
      cursor = (cursor as Record<string, unknown>)[segment];
    }
    return cursor;
  }

  it('五字段（图集开关/价格/摘要/图文详读/空态文案）点分路径全部在 propsSchema 中可寻址', () => {
    expect(uiSchema).toHaveLength(5);
    expect(uiSchema.map((field) => field.prop)).toEqual(['gallery.enabled', 'showPrice', 'showSummary', 'showDetail', 'emptyState.text']);
    for (const field of uiSchema) {
      expect(schemaAt(field.prop), field.prop).toBeTruthy();
    }
  });

  it('defaultValue/maxLength 与 propsSchema 同列', () => {
    for (const field of uiSchema) {
      const schema = schemaAt(field.prop)!;
      if (field.defaultValue !== undefined && schema.default !== undefined) {
        expect(field.defaultValue, field.prop).toEqual(schema.default);
      }
      if (field.maxLength !== undefined) {
        expect(field.maxLength, field.prop).toBe(schema.maxLength);
      }
    }
  });

  it('defaultValue 与 productDetailDefaultProps 逐字段同值（表单缺省 = 运行时缺省）', () => {
    for (const field of uiSchema) {
      expect(field.defaultValue, field.prop).toEqual(defaultPropsAt(field.prop));
    }
  });
});
