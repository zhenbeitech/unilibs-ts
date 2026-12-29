import type { ComponentManifest } from '../types.js';

export const spacerManifest: ComponentManifest = {
  type: 'spacer',
  version: '1.0.0',
  name: '间距',
  category: 'basic',
  description: '占位间隔',
  capabilities: { children: false, style: [] },
  propsSchema: {
    type: 'object',
    properties: {
      height: { type: 'integer', minimum: 0, maximum: 200, default: 16, description: '高度(px)' },
    },
    additionalProperties: false,
  },
  uiSchema: [{ prop: 'height', label: '高度', setter: 'number', order: 1 }],
  editor: { scaffold: { type: 'spacer', props: { height: 16 } } },
};
