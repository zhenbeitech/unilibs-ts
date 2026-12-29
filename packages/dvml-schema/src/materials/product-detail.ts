import type { ComponentManifest } from '../types.js';

/**
 * product-detail 保留物料（spec v1.0：保留物家族第二个成员，首个 product-list）。
 * 产品详情页 = 含本物料的 DVML 页面（叶子物料，无 children）；实例绑定走路由
 * query（ctx.params.product_uuid，dvml-renderer 协议扩展透传），数据走类型化端点
 * GET /api/v1/public/content/products/{product_uuid}，由 user 端注册运行时实现
 * 原生渲染（同 form/product-list 物料的宿主注册模式）；画布未注册时渲染共享
 * 骨架预览（图集大图 + 价格条 + 详读占位 + 「端上效果为准」角标，见
 * dvml-renderer SKELETON_MATERIALS）。
 *
 * props 字段表与后端 SEMANTIC 层逐字段同构（封闭世界）：无必填段（纯展示型），
 * 段可缺省（缺省=默认值），段内字段白名单，未知键拒绝。动作条（询价/联系）
 * 不在 v1（待 kefu 集成），v1 为纯展示型。
 */

// ---------- Props 类型（协议权威，编辑器与运行时共用） ----------

/** type 别名（非 interface）：对象字面量类型可赋给 Record<string, unknown>（scaffold props 契约） */
export type ProductDetailProps = {
  /** 图集开关；图源读 productDetailJson.images 前端契约，缺省/解析失败回落 coverUrl 单图 */
  gallery?: { enabled?: boolean };
  /** 价格读 productDetailJson.price（容错，缺省不渲染） */
  showPrice?: boolean;
  showSummary?: boolean;
  /** 图文详读（productDetailJson.detail 富文本/图片数组，前端契约容错） */
  showDetail?: boolean;
  /** 未绑定实例/产品不可见时的空态 */
  emptyState?: { text?: string };
};

/** 字段表全量缺省值（编辑器 scaffold 与运行时宽容解析共用同一张缺省列） */
export const productDetailDefaultProps: ProductDetailProps = {
  gallery: { enabled: true },
  showPrice: true,
  showSummary: true,
  showDetail: true,
  emptyState: { text: '暂无产品' },
};

export const productDetailManifest: ComponentManifest = {
  type: 'product-detail',
  version: '1.0.0',
  name: '产品详情',
  category: 'business',
  reserved: true,
  description: '产品详情保留物料：图集/价格/摘要/图文详读，实例走路由 query（C 端原生渲染，画布为占位预览）',
  capabilities: { children: false, style: ['margin', 'background'] },
  propsSchema: {
    type: 'object',
    properties: {
      gallery: {
        type: 'object',
        properties: {
          enabled: { type: 'boolean', default: true, description: '显示图集（缺省回落 coverUrl 单图）' },
        },
        additionalProperties: false,
      },
      showPrice: { type: 'boolean', default: true, description: '显示价格' },
      showSummary: { type: 'boolean', default: true, description: '显示摘要' },
      showDetail: { type: 'boolean', default: true, description: '显示图文详读' },
      emptyState: {
        type: 'object',
        properties: {
          text: { type: 'string', maxLength: 64, default: '暂无产品', description: '空态文案' },
        },
        additionalProperties: false,
      },
    },
    additionalProperties: false,
  },
  editor: { scaffold: { type: 'product-detail', props: productDetailDefaultProps } },
  /** 嵌套段字段用点分路径寻址（读下钻 props.gallery.enabled，写走 updateProps 路径语义）；
   * defaultValue 与 propsSchema 各字段 default 同列——表单回显缺省、写回缺省不落 props */
  uiSchema: [
    { prop: 'gallery.enabled', label: '显示图集', setter: 'boolean', defaultValue: true, order: 1 },
    { prop: 'showPrice', label: '显示价格', setter: 'boolean', defaultValue: true, order: 2 },
    { prop: 'showSummary', label: '显示摘要', setter: 'boolean', defaultValue: true, order: 3 },
    { prop: 'showDetail', label: '显示图文详读', setter: 'boolean', defaultValue: true, order: 4 },
    { prop: 'emptyState.text', label: '空态文案', setter: 'string', defaultValue: '暂无产品', maxLength: 64, order: 5 },
  ],
};
