import type { ComponentManifest } from '../types.js';

export const goodsListManifest: ComponentManifest = {
  type: 'goods-list',
  version: '1.0.0',
  name: '商品列表',
  category: 'ecommerce',
  description: '数据绑定商品流（页面级 productFeed 数据源绑定公开产品流，逐条渲染商品卡）',
  capabilities: { children: false, dataBinding: true, style: ['margin', 'background'] },
  propsSchema: {
    type: 'object',
    properties: {
      source: { type: 'string', default: 'goodsFeed', description: '数据源键（页面 dataSources）' },
      columns: { type: 'integer', enum: [1, 2], default: 2, description: '列数' },
      showSales: { type: 'boolean', default: true, description: '显示销量' },
      emptyText: { type: 'string', maxLength: 32, default: '暂无商品', description: '空态文案' },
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
        { label: '双列', value: 2 },
      ],
      order: 2,
    },
    { prop: 'showSales', label: '显示销量', setter: 'boolean', order: 3 },
    { prop: 'emptyText', label: '空态文案', setter: 'string', order: 4 },
  ],
  editor: {
    scaffold: { type: 'goods-list', props: { source: 'goodsFeed', columns: 2, showSales: true, emptyText: '暂无商品' } },
  },
};
