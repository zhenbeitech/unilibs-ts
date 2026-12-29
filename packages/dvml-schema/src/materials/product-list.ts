import type { ComponentManifest } from '../types.js';

/**
 * product-list 保留物料（spec v2：一切页面皆 DVML 文档，列表页 = 保留物料）。
 * 搜索/排序/分页/三布局/空态的完整产品列表，数据走公开产品流
 * GET /api/v1/public/content/products，由 user 端注册运行时实现原生渲染
 * （同 form 物料的宿主注册模式）；画布未注册时渲染共享骨架预览
 * （三布局版式 + 「端上效果为准」角标，见 dvml-renderer SKELETON_MATERIALS）。
 *
 * props 字段表与后端 SEMANTIC 层逐字段同构（封闭世界）：段可缺省（缺省=
 * 默认值），card.layout 与 itemAction.type 必填，段内字段白名单，未知键拒绝。
 * itemAction 两值（v1.1）：content_detail（兼容既有页面）/ product_detail
 * （跨字段条件必填 pageKey，AJV oneOf 同构）。
 */

// ---------- Props 类型（协议权威，编辑器与运行时共用） ----------

export type ProductListCardLayout = 'horizontal' | 'grid_two' | 'large';
/** 与服务端产品流排序四值同构（价格空恒最后，由服务端语义保证） */
export type ProductListSortKey = 'latest' | 'title' | 'price_asc' | 'price_desc';
export type ProductListPageMode = 'load_more' | 'infinite';

/**
 * 条目点击动作（spec v1.1 两值）：content_detail 跳万能内容落地页（兼容既有页面）；
 * product_detail 跳产品详情页（pageKey 指向详情页 DVML 页键，引擎不验其存在性——
 * 与 source.catalogUuid 同决策，console 选择器供值，运行时 404 走空态）。
 * 两分支互斥：content_detail 不携带 pageKey（AJV oneOf 条件必填同构）。
 */
export type ProductListItemAction = { type: 'content_detail' } | { type: 'product_detail'; pageKey: string };

/** type 别名（非 interface）：对象字面量类型可赋给 Record<string, unknown>（scaffold props 契约） */
export type ProductListProps = {
  /** 数据来源：null = 全部上架产品 */
  source?: { catalogUuid?: string | null };
  search?: { enabled?: boolean; placeholder?: string };
  card: { layout: ProductListCardLayout; showPrice?: boolean; showSummary?: boolean };
  sort?: { default?: ProductListSortKey };
  pagination?: { mode?: ProductListPageMode; pageSize?: number };
  emptyState?: { text?: string };
  itemAction: ProductListItemAction;
};

/** 字段表全量缺省值（编辑器 scaffold 与运行时宽容解析共用同一张缺省列） */
export const productListDefaultProps: ProductListProps = {
  source: { catalogUuid: null },
  search: { enabled: true, placeholder: '搜索' },
  card: { layout: 'horizontal', showPrice: true, showSummary: false },
  sort: { default: 'latest' },
  pagination: { mode: 'load_more', pageSize: 10 },
  emptyState: { text: '暂无产品' },
  itemAction: { type: 'content_detail' },
};

export const productListManifest: ComponentManifest = {
  type: 'product-list',
  version: '1.0.0',
  name: '产品列表',
  category: 'business',
  reserved: true,
  description: '产品列表保留物料：搜索/排序/分页/三布局，数据走公开产品流（C 端原生渲染，画布为占位预览）',
  capabilities: { children: false, style: ['margin', 'background'] },
  propsSchema: {
    type: 'object',
    required: ['card', 'itemAction'],
    properties: {
      source: {
        type: 'object',
        properties: {
          catalogUuid: { type: ['string', 'null'], maxLength: 64, description: '产品目录 uuid（null = 全部上架产品）' },
        },
        additionalProperties: false,
      },
      search: {
        type: 'object',
        properties: {
          enabled: { type: 'boolean', default: true, description: '显示搜索框' },
          placeholder: { type: 'string', maxLength: 32, default: '搜索', description: '搜索占位文案' },
        },
        additionalProperties: false,
      },
      card: {
        type: 'object',
        required: ['layout'],
        properties: {
          layout: { type: 'string', enum: ['horizontal', 'grid_two', 'large'], description: '卡片布局（必填）' },
          showPrice: { type: 'boolean', default: true, description: '显示价格' },
          showSummary: { type: 'boolean', default: false, description: '显示摘要' },
        },
        additionalProperties: false,
      },
      sort: {
        type: 'object',
        properties: {
          default: { type: 'string', enum: ['latest', 'title', 'price_asc', 'price_desc'], default: 'latest', description: '默认排序' },
        },
        additionalProperties: false,
      },
      pagination: {
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['load_more', 'infinite'], default: 'load_more', description: '分页模式' },
          pageSize: { type: 'integer', minimum: 1, maximum: 50, default: 10, description: '每页条数' },
        },
        additionalProperties: false,
      },
      emptyState: {
        type: 'object',
        properties: {
          text: { type: 'string', maxLength: 64, default: '暂无产品', description: '空态文案' },
        },
        additionalProperties: false,
      },
      /**
       * oneOf 条件必填（跨字段约束）：type=content_detail 无 pageKey；
       * type=product_detail 必须 pageKey 含非空白字符（pattern \S，与服务端
       * isBlank 语义对齐）、≤64。两分支互斥，未知 type 两分支皆不匹配即拒绝。
       */
      itemAction: {
        type: 'object',
        oneOf: [
          {
            type: 'object',
            required: ['type'],
            properties: {
              type: { type: 'string', const: 'content_detail', description: '点击动作：跳万能内容落地页' },
            },
            additionalProperties: false,
          },
          {
            type: 'object',
            required: ['type', 'pageKey'],
            properties: {
              type: { type: 'string', const: 'product_detail', description: '点击动作：跳产品详情页' },
              pageKey: { type: 'string', minLength: 1, maxLength: 64, pattern: '\\S', description: '产品详情页 DVML 页键（引擎不验其存在性）' },
            },
            additionalProperties: false,
          },
        ],
      },
    },
    additionalProperties: false,
  },
  editor: { scaffold: { type: 'product-list', props: productListDefaultProps } },
  /** 嵌套段字段用点分路径寻址（读下钻 props.card.layout，写走 updateProps 路径语义）；
   * defaultValue 与 propsSchema 各字段 default 同列——表单回显缺省、写回缺省不落 props */
  uiSchema: [
    {
      prop: 'card.layout',
      label: '卡片布局',
      setter: 'enum',
      defaultValue: 'horizontal',
      options: [
        { value: 'horizontal', label: '横滑列表（左图右文单列）' },
        { value: 'grid_two', label: '双列网格（上图下文两列）' },
        { value: 'large', label: '大图橱窗（通栏大图单列）' },
      ],
      hint: '横滑=列表页经典样式；双列=浏览效率优先；大图=视觉冲击优先',
      order: 1,
    },
    { prop: 'search.enabled', label: '显示搜索框', setter: 'boolean', defaultValue: true, order: 2 },
    { prop: 'search.placeholder', label: '搜索占位文案', setter: 'string', defaultValue: '搜索', maxLength: 32, order: 3 },
    { prop: 'card.showPrice', label: '显示价格', setter: 'boolean', defaultValue: true, order: 4 },
    { prop: 'card.showSummary', label: '显示摘要', setter: 'boolean', defaultValue: false, order: 5 },
    {
      prop: 'sort.default',
      label: '默认排序',
      setter: 'enum',
      defaultValue: 'latest',
      options: [
        { value: 'latest', label: '最新上架' },
        { value: 'title', label: '名称' },
        { value: 'price_asc', label: '价格从低到高' },
        { value: 'price_desc', label: '价格从高到低' },
      ],
      order: 6,
    },
    {
      prop: 'pagination.mode',
      label: '分页模式',
      setter: 'enum',
      defaultValue: 'load_more',
      options: [
        { value: 'load_more', label: '点击加载更多' },
        { value: 'infinite', label: '滚动到底自动加载' },
      ],
      order: 7,
    },
    { prop: 'pagination.pageSize', label: '每页条数（1-50）', setter: 'number', defaultValue: 10, min: 1, max: 50, order: 8 },
    { prop: 'emptyState.text', label: '空态文案', setter: 'string', defaultValue: '暂无产品', maxLength: 64, order: 9 },
    {
      prop: 'source.catalogUuid',
      label: '产品目录 uuid（可选）',
      setter: 'string',
      defaultValue: null,
      placeholder: '留空 = 全部上架产品',
      maxLength: 64,
      hint: '内容中心产品分类的 uuid；留空展示全部上架产品',
      order: 10,
    },
  ],
};
