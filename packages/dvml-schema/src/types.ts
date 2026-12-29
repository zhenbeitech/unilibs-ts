/**
 * DVML Page DSL v1.0 类型定义 —— 协议权威，与 schemas.ts 的 JSON Schema 同步演进。
 *
 * 规则（原方案 §87）：
 * - 新字段必须先更新 Schema 再改这里；
 * - Node 含 id/type/props/style/children + M5 的 data/events；visible/loop 为 V2 字段；
 * - 私有扩展只允许 x-* 前缀，未知字段禁止静默吞。
 */

export const SCHEMA_VERSION = '1.0';

export type StyleValue = string | number;

/** 跨端公共样式（白名单见 dvml-core STYLE_PROPS），键 camelCase，值可为 $theme.* token 引用 */
export type NodeStyle = Record<string, StyleValue>;

export interface PageNode {
  id: string;
  type: string;
  props?: Record<string, unknown>;
  style?: NodeStyle;
  /** M5 数据绑定声明（原方案 §21）：`{ source: '<dataSources 键>' }` */
  data?: NodeData;
  /** M5 事件声明（原方案 §23）：V1 仅 tap 单事件单动作 */
  events?: NodeEvents;
  children?: Array<PageNode>;
}

// ---------- Action DSL（原方案 §23，V1 标准动作五枚） ----------

export interface NavigateAction {
  type: 'navigate';
  /** 路由注册表（设计文档 §八）：`dvml:{pageKey}` / `app:{内部路径}` / `http(s)://…` */
  target: string;
}

export interface BackAction {
  type: 'back';
}

export interface OpenUrlAction {
  type: 'openUrl';
  /** 仅 http/https（安全红线 §53）；weapp 经内置 webview 容器页 */
  url: string;
}

export interface ToastAction {
  type: 'toast';
  text: string;
  duration?: number;
}

export interface ShareAction {
  type: 'share';
  title?: string;
  path?: string;
  imageUrl?: string;
}

export type DvmlAction = NavigateAction | BackAction | OpenUrlAction | ToastAction | ShareAction;

export type DvmlActionType = DvmlAction['type'];

export interface NodeEvents {
  tap?: DvmlAction;
}

// ---------- Data DSL（原方案 §21，V1 类型化数据源） ----------

/** 组件侧数据绑定声明：引用页面级 dataSources 的键 */
export interface NodeData {
  source: string;
}

/** 内容公开流数据源（绑定 GET /api/v1/public/content/feed） */
export interface ContentFeedSource {
  type: 'contentFeed';
  /** 1-50，缺省 10 */
  limit?: number;
  catalogUuid?: string | null;
  /** 标题/摘要模糊过滤（服务端 keyword，不区分大小写） */
  keyword?: string | null;
}

/**
 * 产品公开流数据源（绑定 GET /api/v1/public/content/products，PageResult 信封）。
 * goods-list 物料的默认 source 键 goodsFeed 即声明本类型；条目价格读类型化
 * `price` 字段（结构化价格一等字段，null = 未定价/询价，端上不渲染）。
 */
export interface ProductFeedSource {
  type: 'productFeed';
  /** 1-50，缺省 10（端内映射为 page_size 单页条数） */
  limit?: number;
  catalogUuid?: string | null;
  /** 标题/摘要模糊过滤（服务端 keyword，不区分大小写） */
  keyword?: string | null;
  /** 排序四值（与服务端产品流同构）：latest 最新上架（缺省）/ title 名称 / price_asc 价格从低到高 / price_desc 价格从高到低（价格空恒最后） */
  sort?: 'latest' | 'title' | 'price_asc' | 'price_desc';
}

/**
 * 通用请求数据源（原方案 §84 request，§76 先做 GET）：页面声明外部数据依赖，
 * 由各端运行时异步直连加载（引擎本身不发请求；凭据不附带；weapp 受业务域名约束）。
 * 仅 GET；url 允许 http(s) 绝对地址或站内根相对路径（相对路径由端内拼 API base）。
 */
export interface RequestSource {
  type: 'request';
  method?: 'GET';
  url: string;
}

export type PageDataSource = ContentFeedSource | ProductFeedSource | RequestSource;

/** 内容 feed 条目（与服务端 ContentFeedItemResp 同形；渲染与编辑器预览共用） */
export interface DvmlFeedItem {
  contentItemUuid: string;
  itemType: string;
  title: string;
  summary: string | null;
  coverUrl: string | null;
  shareUuid: string;
  publishedAt: string | null;
  /** request 数据源条目的跳转地址（有 shareUuid 走内容落地页，否则有 url 走外链） */
  url?: string | null;
  /** 商品字段（request 数据源容错读取，goods-list 渲染用） */
  price?: string | null;
  originalPrice?: string | null;
  salesText?: string | null;
  badge?: string | null;
}

export interface ThemeTokens {
  colors?: Record<string, string>;
  spacing?: Record<string, number>;
  radius?: Record<string, number>;
}

export interface PageMeta {
  createdBy?: string;
  updatedAt?: string;
}

export interface PageSchema {
  schemaVersion: string;
  page: {
    id: string;
    name: string;
    root: PageNode;
  };
  theme?: ThemeTokens;
  /** M5 类型化数据源定义（键 → 源描述）；组件经 node.data.source 引用 */
  dataSources?: Record<string, PageDataSource>;
  meta?: PageMeta;
}

// ---------- Component Manifest（原方案 §8 简化版） ----------

export interface NodeCapabilities {
  /** 能否拥有 children（原方案 §7：Tree Validator 依此拦非法父子） */
  children?: boolean;
  dataBinding?: boolean;
  events?: Array<string>;
  /** 本物料允许覆盖的 style 白名单子集；缺省表示全白名单可用 */
  style?: Array<string>;
}

/** 拖入画布时的默认节点（原方案 §33 scaffold，运营拖入即用） */
export interface MaterialScaffold {
  type: string;
  props?: Record<string, unknown>;
  children?: Array<MaterialScaffold>;
}

export interface ComponentManifest {
  type: string;
  version: string;
  name: string;
  category: 'layout' | 'basic' | 'marketing' | 'activity' | 'corporate' | 'ecommerce' | 'business';
  icon?: string;
  description?: string;
  capabilities: NodeCapabilities;
  /** JSON Schema Draft 2020-12 对象；编辑私有元数据只允许 x-* */
  propsSchema: Record<string, unknown>;
  /** Inspector 编辑描述（UI Schema，原方案 §10），禁止混入 Page JSON */
  uiSchema?: Array<UiField>;
  /** 拖入画布时的默认节点 */
  editor?: { scaffold?: MaterialScaffold };
  /**
   * 模板型自定义物料（企业自定义组件，原方案 §64 remote material 的 V2 形态）：
   * 渲染树用现有物料拼装，props 值经 `${path}` 绑定到组件实例 props ——
   * 实例化产物是标准节点树，画布/H5/weapp 三端零差异；不引入任何企业代码。
   */
  'x-template'?: MaterialScaffold;
  /**
   * 保留物料：页面级、交互语义收敛的整页能力黑盒物料（渲染归宿主 RUNTIME +
   * 共享 SKELETON 兜底，props 封闭世界服务端定向校验）；与 form（内嵌组件，
   * 共用机制通道但非页面级能力）区分。判定规则见服务端
   * 架构定稿 spec §1.2。
   */
  reserved?: true;
}

// ---------- UI Schema ----------

export type SetterType =
  | 'string'
  | 'textarea'
  | 'number'
  | 'boolean'
  | 'enum'
  | 'color'
  | 'image'
  | 'array'
  | 'object'
  | 'jump'
  /** 事件动作编辑器（编辑 node.events.tap，五动作复合 setter） */
  | 'action';

export interface UiEnumOption {
  label: string;
  value: string | number | boolean;
}

export interface UiField {
  /**
   * 对应 propsSchema.properties 的键；支持点分嵌套路径（如 `card.layout`，
   * 读经路径下钻，写经 updateProps 的路径语义落到嵌套键）
   */
  prop: string;
  label: string;
  setter: SetterType;
  group?: string;
  order?: number;
  options?: Array<UiEnumOption>;
  placeholder?: string;
  /** 缺省值：props 未写该键时的表单回显值；写回等于缺省值时不写入 props（段可缺省语义） */
  defaultValue?: unknown;
  /** 控件下方的一句说明文案（如布局示意/字段语义） */
  hint?: string;
  /** string/textarea 的输入长度上限（与 propsSchema maxLength 对齐，输入层先拦） */
  maxLength?: number;
  /** number 的下限/上限（与 propsSchema minimum/maximum 对齐，InputNumber 输入层先拦） */
  min?: number;
  max?: number;
  /** setter === 'array' 时的条目字段描述 */
  itemFields?: Array<UiField>;
  /** 简单等值条件显示 */
  showIf?: { prop: string; value: unknown };
}

// ---------- 校验结果 ----------

export interface SchemaIssue {
  /** JSON Pointer 形式的出错位置，如 /page/root/children/0/props */
  path: string;
  message: string;
}

export interface SchemaResult {
  ok: boolean;
  issues: Array<SchemaIssue>;
  /**
   * 运行时无法做 JSON Schema 校验（如小程序禁动态代码生成，AJV codegen 不可用）
   * 时为 true：协议层跳过校验放行，合法性由服务端发布前权威校验保证。
   */
  degraded?: boolean;
}
