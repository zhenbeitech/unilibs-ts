import type { ComponentManifest } from '../types.js';

/**
 * content-list（设计文档 §6.4：业务验证物料，替代原方案 goods-list 的业务位）。
 * 绑定页面级 contentFeed 数据源（GET /api/v1/public/content/feed），逐条渲染
 * 内容卡片，点击经路由注册表跳内容落地页；商品域落地后 goods-list 按同一契约补位。
 */
export const contentListManifest: ComponentManifest = {
  type: 'content-list',
  version: '1.0.0',
  name: '内容列表',
  category: 'business',
  description: '绑定内容流数据源，逐条渲染内容卡片（真实数据）',
  capabilities: { children: false, dataBinding: true, style: ['margin', 'background'] },
  propsSchema: {
    type: 'object',
    required: ['source'],
    properties: {
      source: { type: 'string', default: 'contentFeed', description: '数据源键（页面 dataSources）' },
      columns: {
        type: 'integer',
        enum: [1, 2],
        default: 1,
        description: '列数',
      },
      showSummary: { type: 'boolean', default: true, description: '显示摘要' },
      emptyText: { type: 'string', default: '暂无内容', description: '空态文案' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'source', label: '数据源', setter: 'string', placeholder: 'dataSources 键', order: 1 },
    {
      prop: 'columns',
      label: '列数',
      setter: 'enum',
      options: [
        { label: '单列', value: 1 },
        { label: '两列', value: 2 },
      ],
      order: 2,
    },
    { prop: 'showSummary', label: '显示摘要', setter: 'boolean', order: 3 },
    { prop: 'emptyText', label: '空态文案', setter: 'string', order: 4 },
  ],
  editor: {
    scaffold: { type: 'content-list', props: { source: 'contentFeed', columns: 1, showSummary: true } },
  },
};
