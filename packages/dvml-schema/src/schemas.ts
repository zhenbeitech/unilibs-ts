/**
 * DVML 协议正式 JSON Schema（Draft 2020-12，原方案 §46）。
 *
 * 本文件是协议的结构契约：页面 JSON、组件 Manifest 的合法性以这里为准，
 * console / user / 服务端三处校验语义必须与这里一致。修改协议必须先改本文件
 * 并补 examples 与测试（原方案 §46/§87.3）。
 */

export const DVML_SCHEMA_BASE = 'https://uniscrm.dev/schemas/dvml';

const JSON_SCHEMA_2020_12 = 'https://json-schema.org/draft/2020-12/schema';

const ID_PATTERN = '^[a-z][a-z0-9-]{0,62}[a-z0-9]$|^[a-z]$';

/** Node DSL（原方案 §5：id/type/props/style/children + M5 data/events；children 经 $id 自引用递归） */
export const nodeSchemaJson = {
  $schema: JSON_SCHEMA_2020_12,
  $id: `${DVML_SCHEMA_BASE}/node/1.0`,
  type: 'object',
  required: ['id', 'type'],
  additionalProperties: false,
  properties: {
    id: { type: 'string', pattern: ID_PATTERN },
    type: { type: 'string', pattern: '^[a-z][a-z0-9-]*$' },
    props: { type: 'object' },
    style: {
      type: 'object',
      additionalProperties: { type: ['string', 'number'] },
    },
    data: { $ref: `${DVML_SCHEMA_BASE}/data/1.0` },
    events: {
      type: 'object',
      additionalProperties: false,
      properties: {
        tap: { $ref: `${DVML_SCHEMA_BASE}/action/1.0` },
      },
    },
    children: { type: 'array', items: { $ref: `${DVML_SCHEMA_BASE}/node/1.0` } },
  },
} as Record<string, unknown>;

/** Theme DSL（原方案 §24，V1 仅 colors/spacing/radius token） */
export const themeSchemaJson = {
  $schema: JSON_SCHEMA_2020_12,
  $id: `${DVML_SCHEMA_BASE}/theme/1.0`,
  type: 'object',
  additionalProperties: false,
  properties: {
    colors: { type: 'object', additionalProperties: { type: 'string' } },
    spacing: { type: 'object', additionalProperties: { type: 'integer' } },
    radius: { type: 'object', additionalProperties: { type: 'integer' } },
  },
} as Record<string, unknown>;

/** Page DSL 顶层结构（原方案 §4：page/theme/dataSources/meta；components 由 Material Registry 提供） */
export const pageSchemaJson = {
  $schema: JSON_SCHEMA_2020_12,
  $id: `${DVML_SCHEMA_BASE}/page/1.0`,
  type: 'object',
  required: ['schemaVersion', 'page'],
  additionalProperties: false,
  properties: {
    schemaVersion: { const: '1.0' },
    page: {
      type: 'object',
      required: ['id', 'name', 'root'],
      additionalProperties: false,
      properties: {
        id: { type: 'string', pattern: ID_PATTERN },
        name: { type: 'string', minLength: 1, maxLength: 64 },
        root: { $ref: `${DVML_SCHEMA_BASE}/node/1.0` },
      },
    },
    theme: { $ref: `${DVML_SCHEMA_BASE}/theme/1.0` },
    dataSources: {
      type: 'object',
      additionalProperties: { $ref: `${DVML_SCHEMA_BASE}/data-source/1.0` },
    },
    meta: { type: 'object' },
  },
} as Record<string, unknown>;

/** Component Manifest（原方案 §8 简化版；propsSchema 本体是 2020-12 对象，x-* 扩展允许） */
export const componentManifestSchemaJson = {
  $schema: JSON_SCHEMA_2020_12,
  $id: `${DVML_SCHEMA_BASE}/component-manifest/1.0`,
  type: 'object',
  required: ['type', 'version', 'name', 'category', 'capabilities', 'propsSchema'],
  additionalProperties: false,
  properties: {
    type: { type: 'string', pattern: '^[a-z][a-z0-9-]*$' },
    version: { type: 'string', pattern: '^\\d+\\.\\d+\\.\\d+$' },
    name: { type: 'string', minLength: 1, maxLength: 32 },
    category: { enum: ['layout', 'basic', 'marketing', 'activity', 'corporate', 'ecommerce', 'business'] },
    icon: { type: 'string', maxLength: 64 },
    description: { type: 'string', maxLength: 200 },
    capabilities: {
      type: 'object',
      additionalProperties: false,
      properties: {
        children: { type: 'boolean' },
        dataBinding: { type: 'boolean' },
        events: { type: 'array', items: { type: 'string' } },
        style: { type: 'array', items: { type: 'string' } },
      },
    },
    propsSchema: { type: 'object' },
    uiSchema: { type: 'array' },
    editor: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scaffold: {
          type: 'object',
          required: ['type'],
          additionalProperties: false,
          properties: {
            type: { type: 'string', pattern: '^[a-z][a-z0-9-]*$' },
            props: { type: 'object' },
            children: {
              type: 'array',
              items: { $ref: '#/$defs/scaffold' },
            },
          },
        },
      },
      'x-template': { $ref: '#/$defs/scaffold' },
    },
    reserved: { const: true },
  },
  $defs: {
    scaffold: {
      type: 'object',
      required: ['type'],
      additionalProperties: false,
      properties: {
        type: { type: 'string', pattern: '^[a-z][a-z0-9-]*$' },
        props: { type: 'object' },
        children: { type: 'array', items: { $ref: '#/$defs/scaffold' } },
      },
    },
  },
} as Record<string, unknown>;

/**
 * Action DSL（原方案 §23）。V1 标准动作五枚，各动作只认自有字段：
 * navigate.target 走路由注册表；openUrl 仅 http/https；其余动作字段见 types.ts。
 */
export const actionSchemaJson = {
  $schema: JSON_SCHEMA_2020_12,
  $id: `${DVML_SCHEMA_BASE}/action/1.0`,
  type: 'object',
  required: ['type'],
  oneOf: [
    {
      type: 'object',
      required: ['type', 'target'],
      additionalProperties: false,
      properties: {
        type: { const: 'navigate' },
        target: { type: 'string', minLength: 1, maxLength: 512 },
      },
    },
    {
      type: 'object',
      required: ['type'],
      additionalProperties: false,
      properties: { type: { const: 'back' } },
    },
    {
      type: 'object',
      required: ['type', 'url'],
      additionalProperties: false,
      properties: {
        type: { const: 'openUrl' },
        url: { type: 'string', pattern: '^https?://', maxLength: 512 },
      },
    },
    {
      type: 'object',
      required: ['type', 'text'],
      additionalProperties: false,
      properties: {
        type: { const: 'toast' },
        text: { type: 'string', minLength: 1, maxLength: 64 },
        duration: { type: 'integer', minimum: 500, maximum: 10000 },
      },
    },
    {
      type: 'object',
      required: ['type'],
      additionalProperties: false,
      properties: {
        type: { const: 'share' },
        title: { type: 'string', maxLength: 64 },
        path: { type: 'string', maxLength: 256 },
        imageUrl: { type: 'string', maxLength: 512 },
      },
    },
  ],
} as Record<string, unknown>;

/**
 * Data DSL（原方案 §21）。组件侧 `data.source` 引用页面级 dataSources 键。
 */
export const dataSchemaJson = {
  $schema: JSON_SCHEMA_2020_12,
  $id: `${DVML_SCHEMA_BASE}/data/1.0`,
  type: 'object',
  required: ['source'],
  additionalProperties: false,
  properties: {
    source: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-z][a-zA-Z0-9-]*$' },
  },
} as Record<string, unknown>;

/**
 * 类型化数据源定义（页面级 dataSources 的值）。contentFeed = 内置内容流；
 * productFeed = 公开产品流（GET /api/v1/public/content/products，goods-list 绑定）；
 * request = 通用 GET 外部数据（原方案 §84）——由端内运行时直连，引擎与服务端
 * 都不做代请求（不提供 SSRF 通道）；weapp 另受微信业务域名白名单约束。
 */
export const dataSourceSchemaJson = {
  $schema: JSON_SCHEMA_2020_12,
  $id: `${DVML_SCHEMA_BASE}/data-source/1.0`,
  type: 'object',
  required: ['type'],
  oneOf: [
    {
      type: 'object',
      required: ['type'],
      additionalProperties: false,
      properties: {
        type: { const: 'contentFeed' },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
        catalogUuid: { type: ['string', 'null'], maxLength: 64 },
        keyword: { type: ['string', 'null'], maxLength: 64 },
      },
    },
    {
      type: 'object',
      required: ['type'],
      additionalProperties: false,
      properties: {
        type: { const: 'productFeed' },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
        catalogUuid: { type: ['string', 'null'], maxLength: 64 },
        keyword: { type: ['string', 'null'], maxLength: 64 },
        sort: { enum: ['latest', 'title', 'price_asc', 'price_desc'] },
      },
    },
    {
      type: 'object',
      required: ['type', 'url'],
      additionalProperties: false,
      properties: {
        type: { const: 'request' },
        method: { const: 'GET' },
        url: { type: 'string', minLength: 1, maxLength: 512, pattern: '^(https?://\\S+|/\\S*)$' },
      },
    },
  ],
} as Record<string, unknown>;

/**
 * 路由注册表（设计文档 §八 V1）：`dvml:{pageKey}` 引擎页 / `app:{内部路径}` /
 * `http(s)://…` 外链。navigate.target 与 Inspector jump setter 共用。
 */
export const DVML_ROUTE_PATTERN = '^(dvml:[a-z][a-z0-9-]{0,62}|app:/pages/[a-z0-9/-]+(\\?\\S*)?|https?://\\S+)$';
