import type { ComponentManifest } from '../types.js';

export const ratingManifest: ComponentManifest = {
  type: 'rating',
  version: '1.0.0',
  name: '评分',
  category: 'ecommerce',
  description: '星级评分（展示型）：实星/空星 + 可选评价数',
  capabilities: { children: false, style: ['margin'] },
  propsSchema: {
    type: 'object',
    properties: {
      value: { type: 'number', minimum: 0, maximum: 5, default: 5, description: '评分（0-5）' },
      count: { type: 'integer', minimum: 0, maximum: 99999, description: '评价数（可选，>0 显示）' },
      size: { type: 'integer', minimum: 10, maximum: 32, default: 14, description: '星号字号(px)' },
      color: { type: 'string', default: '#faad14', description: '实星颜色' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'value', label: '评分(0-5)', setter: 'number', order: 1 },
    { prop: 'count', label: '评价数', setter: 'number', order: 2, placeholder: '0 = 不显示' },
    { prop: 'size', label: '星号字号(px)', setter: 'number', order: 3 },
    { prop: 'color', label: '实星颜色', setter: 'color', order: 4 },
  ],
  editor: { scaffold: { type: 'rating', props: { value: 5, count: 128, size: 14, color: '#faad14' } } },
};
