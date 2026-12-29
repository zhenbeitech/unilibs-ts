import type { ComponentManifest } from '../types.js';

export const dividerManifest: ComponentManifest = {
  type: 'divider',
  version: '1.0.0',
  name: '分割线',
  category: 'layout',
  description: '水平细分隔线，区分内容板块',
  capabilities: { children: false, style: [] },
  propsSchema: {
    type: 'object',
    properties: {
      margin: { type: 'integer', minimum: 0, maximum: 96, default: 12, description: '上下留白(px)' },
      color: { type: 'string', default: '#eeeeee', description: '线色' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'margin', label: '上下留白(px)', setter: 'number', order: 1 },
    { prop: 'color', label: '线色', setter: 'color', order: 2 },
  ],
  editor: { scaffold: { type: 'divider', props: { margin: 12, color: '#eeeeee' } } },
};
