import type { ComponentManifest } from '../types.js';

export const tagGroupManifest: ComponentManifest = {
  type: 'tag-group',
  version: '1.0.0',
  name: '标签组',
  category: 'basic',
  description: '一行卖点/亮点标签（如：正品保障 · 极速发货）',
  capabilities: { children: false, style: ['margin'] },
  propsSchema: {
    type: 'object',
    required: ['tags'],
    properties: {
      tags: {
        type: 'array',
        maxItems: 12,
        items: { type: 'string', maxLength: 16 },
        description: '标签文案',
      },
      color: { type: 'string', default: '#1677ff', description: '文字色' },
      background: { type: 'string', default: '#e8f1ff', description: '底色' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'tags', label: '标签（每项一条）', setter: 'array', order: 1 },
    { prop: 'color', label: '文字色', setter: 'color', order: 2 },
    { prop: 'background', label: '底色', setter: 'color', order: 3 },
  ],
  editor: {
    scaffold: {
      type: 'tag-group',
      props: { tags: ['正品保障', '极速发货', '7天无理由'], color: '#1677ff', background: '#e8f1ff' },
    },
  },
};
