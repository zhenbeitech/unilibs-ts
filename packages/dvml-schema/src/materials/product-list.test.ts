import { describe, expect, it } from 'vitest';

import { compilePropsValidator } from '../validator.js';
import { productListDefaultProps, productListManifest } from './product-list.js';
import { BUILTIN_MATERIALS } from './index.js';

/**
 * product-list 保留物料 props 契约（spec v2 §2.1 字段表，封闭世界）：
 * 与后端 SEMANTIC 层逐字段同构——段可缺省（缺省=默认值），card.layout 与
 * itemAction.type 必填，段内字段白名单，未知键拒绝。
 */

const validate = compilePropsValidator(productListManifest.type, productListManifest.propsSchema);

describe('product-list 物料注册', () => {
  it('已注册进 BUILTIN_MATERIALS，元信息与 contentList 同组（business、无 children）', () => {
    const manifest = BUILTIN_MATERIALS.find((m) => m.type === 'product-list');
    expect(manifest).toBe(productListManifest);
    expect(productListManifest.name).toBe('产品列表');
    expect(productListManifest.category).toBe('business');
    expect(productListManifest.capabilities.children).toBe(false);
  });

  it('productListDefaultProps 自身通过 propsSchema（= scaffold 落画布即合法）', () => {
    expect(validate(productListDefaultProps).ok).toBe(true);
    expect(productListManifest.editor?.scaffold).toEqual({ type: 'product-list', props: productListDefaultProps });
  });

  it('defaultProps 覆盖字段表全部缺省值', () => {
    expect(productListDefaultProps).toEqual({
      source: { catalogUuid: null },
      search: { enabled: true, placeholder: '搜索' },
      card: { layout: 'horizontal', showPrice: true, showSummary: false },
      sort: { default: 'latest' },
      pagination: { mode: 'load_more', pageSize: 10 },
      emptyState: { text: '暂无产品' },
      itemAction: { type: 'content_detail' },
    });
  });
});

describe('product-list propsSchema 校验', () => {
  it('完整合法 props 通过', () => {
    const props = {
      source: { catalogUuid: 'cat-9' },
      search: { enabled: false, placeholder: '找产品' },
      card: { layout: 'grid_two', showPrice: false, showSummary: true },
      sort: { default: 'title' },
      pagination: { mode: 'infinite', pageSize: 20 },
      emptyState: { text: '空空如也' },
      itemAction: { type: 'content_detail' },
    };
    expect(validate(props).ok).toBe(true);
  });

  it('段可缺省：仅必填段（card.layout + itemAction.type）即合法', () => {
    expect(validate({ card: { layout: 'large' }, itemAction: { type: 'content_detail' } }).ok).toBe(true);
    // 段内字段同样可缺省（缺省=默认值）
    expect(validate({ card: { layout: 'horizontal' }, itemAction: { type: 'content_detail' }, pagination: {} }).ok).toBe(true);
  });

  it('source.catalogUuid 允许 null（= 全部上架产品）', () => {
    expect(validate({ source: { catalogUuid: null }, card: { layout: 'horizontal' }, itemAction: { type: 'content_detail' } }).ok).toBe(true);
  });

  it('顶层未知键拒绝', () => {
    const props = { hotelId: 'x', card: { layout: 'horizontal' }, itemAction: { type: 'content_detail' } };
    expect(validate(props).ok).toBe(false);
  });

  it('段内未知键拒绝（白名单封闭世界）', () => {
    const base = { card: { layout: 'horizontal' }, itemAction: { type: 'content_detail' } };
    expect(validate({ ...base, search: { enabled: true, autofocus: true } }).ok).toBe(false);
    expect(validate({ ...base, card: { layout: 'horizontal', badge: true } }).ok).toBe(false);
    expect(validate({ ...base, pagination: { mode: 'load_more', pageSize: 10, total: 99 } }).ok).toBe(false);
  });

  it('必填项缺失拒绝：card / itemAction / card.layout / itemAction.type', () => {
    expect(validate({}).ok).toBe(false);
    expect(validate({ itemAction: { type: 'content_detail' } }).ok).toBe(false);
    expect(validate({ card: { layout: 'horizontal' } }).ok).toBe(false);
    expect(validate({ card: {}, itemAction: { type: 'content_detail' } }).ok).toBe(false);
    expect(validate({ card: { layout: 'horizontal' }, itemAction: {} }).ok).toBe(false);
  });

  it('坏枚举拒绝：card.layout / sort.default / pagination.mode / itemAction.type', () => {
    const base = { itemAction: { type: 'content_detail' } };
    expect(validate({ ...base, card: { layout: 'panoramic' } }).ok).toBe(false);
    expect(validate({ card: { layout: 'horizontal' }, itemAction: { type: 'content_detail' }, sort: { default: 'price' } }).ok).toBe(false);
    expect(validate({ card: { layout: 'horizontal' }, itemAction: { type: 'content_detail' }, pagination: { mode: 'auto' } }).ok).toBe(false);
    expect(validate({ card: { layout: 'horizontal' }, itemAction: { type: 'open_url' } }).ok).toBe(false);
  });

  it('排序扩展四值：sort.default price_asc / price_desc 通过，未知值仍拒绝', () => {
    const base = { card: { layout: 'horizontal' }, itemAction: { type: 'content_detail' } };
    expect(validate({ ...base, sort: { default: 'price_asc' } }).ok).toBe(true);
    expect(validate({ ...base, sort: { default: 'price_desc' } }).ok).toBe(true);
    // 与服务端四值枚举同构；价格空恒最后由服务端语义保证，协议层只认枚举
    expect(validate({ ...base, sort: { default: 'popular' } }).ok).toBe(false);
  });

  it('越界拒绝：pageSize 1-50 / placeholder ≤32 / emptyState.text ≤64 / catalogUuid ≤64', () => {
    const base = { card: { layout: 'horizontal' }, itemAction: { type: 'content_detail' } };
    expect(validate({ ...base, pagination: { pageSize: 51 } }).ok).toBe(false);
    expect(validate({ ...base, pagination: { pageSize: 0 } }).ok).toBe(false);
    expect(validate({ ...base, pagination: { pageSize: 10.5 } }).ok).toBe(false);
    expect(validate({ ...base, search: { placeholder: 'x'.repeat(33) } }).ok).toBe(false);
    expect(validate({ ...base, emptyState: { text: 'x'.repeat(65) } }).ok).toBe(false);
    expect(validate({ ...base, source: { catalogUuid: 'x'.repeat(65) } }).ok).toBe(false);
  });

  it('类型不符拒绝：catalogUuid 非字符串非 null / enabled 非布尔 / pageSize 非整数', () => {
    const base = { card: { layout: 'horizontal' }, itemAction: { type: 'content_detail' } };
    expect(validate({ ...base, source: { catalogUuid: 42 } }).ok).toBe(false);
    expect(validate({ ...base, search: { enabled: 'yes' } }).ok).toBe(false);
    expect(validate({ ...base, pagination: { pageSize: '20' } }).ok).toBe(false);
  });
});

describe('product-list itemAction 条件必填（spec §一.3：product_detail ⇒ pageKey 必填）', () => {
  it('content_detail 通过，且不允许携带 pageKey（两分支互斥）', () => {
    expect(validate({ card: { layout: 'horizontal' }, itemAction: { type: 'content_detail' } }).ok).toBe(true);
    expect(validate({ card: { layout: 'horizontal' }, itemAction: { type: 'content_detail', pageKey: 'detail' } }).ok).toBe(false);
  });

  it('product_detail 带 pageKey 通过', () => {
    expect(validate({ card: { layout: 'horizontal' }, itemAction: { type: 'product_detail', pageKey: 'product-detail' } }).ok).toBe(true);
  });

  it('product_detail 缺 pageKey / 空串 / 纯空白 / 越长拒绝', () => {
    expect(validate({ card: { layout: 'horizontal' }, itemAction: { type: 'product_detail' } }).ok).toBe(false);
    expect(validate({ card: { layout: 'horizontal' }, itemAction: { type: 'product_detail', pageKey: '' } }).ok).toBe(false);
    // 纯空白与服务端 isBlank 语义对齐（pattern \S：含非空白字符即可）
    expect(validate({ card: { layout: 'horizontal' }, itemAction: { type: 'product_detail', pageKey: ' ' } }).ok).toBe(false);
    expect(validate({ card: { layout: 'horizontal' }, itemAction: { type: 'product_detail', pageKey: '　' } }).ok).toBe(false);
    expect(validate({ card: { layout: 'horizontal' }, itemAction: { type: 'product_detail', pageKey: 'x'.repeat(65) } }).ok).toBe(false);
  });

  it('product_detail pageKey 含非空白字符即合法（空格夹页键不误伤）', () => {
    expect(validate({ card: { layout: 'horizontal' }, itemAction: { type: 'product_detail', pageKey: 'a b' } }).ok).toBe(true);
  });

  it('未知 type 两分支皆不匹配拒绝（既有 open_url 用例语义保持）', () => {
    expect(validate({ card: { layout: 'horizontal' }, itemAction: { type: 'goods_detail' } }).ok).toBe(false);
  });
});

describe('product-list uiSchema（Inspector 编辑面）', () => {
  const uiSchema = productListManifest.uiSchema ?? [];

  /** propsSchema 沿点分路径下钻取叶子 schema */
  function schemaAt(path: string): Record<string, unknown> | undefined {
    let cursor: unknown = productListManifest.propsSchema;
    for (const segment of path.split('.')) {
      const properties = (cursor as { properties?: Record<string, unknown> } | undefined)?.properties;
      cursor = properties?.[segment];
    }
    return cursor as Record<string, unknown> | undefined;
  }

  it('10 字段点分路径全部在 propsSchema 中可寻址（键存在）', () => {
    expect(uiSchema).toHaveLength(10);
    for (const field of uiSchema) {
      expect(schemaAt(field.prop), field.prop).toBeTruthy();
    }
  });

  it('enum 选项与 propsSchema 枚举一致；defaultValue/maxLength/min/max 与 schema 同列', () => {
    for (const field of uiSchema) {
      const schema = schemaAt(field.prop)!;
      if (field.setter === 'enum') {
        expect((field.options ?? []).map((option) => option.value).sort(), field.prop).toEqual([...(schema.enum as Array<unknown>)].sort());
      }
      // schema 声明了 default 的字段（可缺省键）与 defaultValue 严格同列；
      // 必填键（card.layout）schema 无 default，其 defaultValue 由缺省列测试兜底
      if (field.defaultValue !== undefined && schema.default !== undefined) {
        expect(field.defaultValue, field.prop).toEqual(schema.default);
      }
      if (field.maxLength !== undefined) {
        expect(field.maxLength, field.prop).toBe(schema.maxLength);
      }
      if (field.min !== undefined) {
        expect(field.min, field.prop).toBe(schema.minimum);
      }
      if (field.max !== undefined) {
        expect(field.max, field.prop).toBe(schema.maximum);
      }
    }
  });

  it('sort.default 排序选项含价格双值（编辑面文案锁定）', () => {
    const sortField = uiSchema.find((field) => field.prop === 'sort.default');
    expect(sortField?.options?.map((option) => option.label)).toEqual(['最新上架', '名称', '价格从低到高', '价格从高到低']);
  });

  it('defaultValue 与 productListDefaultProps 逐字段同值（表单缺省 = 运行时缺省）', () => {
    for (const field of uiSchema) {
      const segments = field.prop.split('.');
      const section = productListDefaultProps[segments[0] as keyof typeof productListDefaultProps] as Record<string, unknown> | undefined;
      // 可空字段（catalogUuid）default 列写 null，与缺省列同形
      expect(field.defaultValue, field.prop).toEqual(section?.[segments[1]!]);
    }
  });
});
