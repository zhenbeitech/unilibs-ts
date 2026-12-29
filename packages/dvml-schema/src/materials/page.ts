import type { ComponentManifest } from '../types.js';

export const pageManifest: ComponentManifest = {
  type: 'page',
  version: '1.0.0',
  name: '页面',
  category: 'layout',
  description: '页面根节点，承载全页背景',
  capabilities: { children: true, style: ['padding', 'backgroundColor'] },
  propsSchema: {
    type: 'object',
    properties: {
      backgroundColor: { type: 'string', default: '#ffffff', description: '页面背景色' },
    },
    additionalProperties: false,
  },
  uiSchema: [{ prop: 'backgroundColor', label: '页面背景色', setter: 'color', order: 1 }],
};
