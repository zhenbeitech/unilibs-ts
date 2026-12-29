import type { ComponentManifest } from '../types.js';

export const gridManifest: ComponentManifest = {
  type: 'grid',
  version: '1.0.0',
  name: '宫格',
  category: 'layout',
  description: '一行均分 N 格：做金刚区入口、图标导航、商品墙时用，子项自动按列宽分格',
  capabilities: { children: true, style: ['padding', 'backgroundColor', 'gap'] },
  propsSchema: {
    type: 'object',
    properties: {
      columns: { type: 'integer', minimum: 1, maximum: 6, default: 4, description: '列数' },
      gap: { type: 'integer', minimum: 0, maximum: 32, default: 8, description: '间距(px)' },
      padding: { type: 'integer', minimum: 0, maximum: 128, default: 0, description: '内边距(px)' },
      backgroundColor: { type: 'string', description: '背景色' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'columns', label: '列数', setter: 'number', order: 1 },
    { prop: 'gap', label: '间距', setter: 'number', order: 2 },
    { prop: 'padding', label: '内边距', setter: 'number', order: 3 },
    { prop: 'backgroundColor', label: '背景色', setter: 'color', order: 4 },
  ],
  editor: {
    scaffold: { type: 'grid', props: { columns: 4, gap: 8 }, children: [] },
  },
};
