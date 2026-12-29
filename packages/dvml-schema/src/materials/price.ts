import type { ComponentManifest } from '../types.js';

export const priceManifest: ComponentManifest = {
  type: 'price',
  version: '1.0.0',
  name: '价格',
  category: 'ecommerce',
  description: '价格行：前缀（券后/到手）+ 现价 + 划线价',
  capabilities: { children: false, style: ['margin'] },
  propsSchema: {
    type: 'object',
    required: ['price'],
    properties: {
      price: { type: 'string', maxLength: 16, description: '现价（如 ¥59）' },
      prefix: { type: 'string', maxLength: 6, description: '前缀文案（可选，如 券后）' },
      originalPrice: { type: 'string', maxLength: 16, description: '划线价（可选）' },
      size: { type: 'integer', minimum: 12, maximum: 40, default: 20, description: '现价字号(px)' },
      color: { type: 'string', default: '#ff4d4f', description: '现价颜色' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'price', label: '现价', setter: 'string', order: 1 },
    { prop: 'prefix', label: '前缀文案', setter: 'string', order: 2, placeholder: '如：券后' },
    { prop: 'originalPrice', label: '划线价', setter: 'string', order: 3 },
    { prop: 'size', label: '现价字号(px)', setter: 'number', order: 4 },
    { prop: 'color', label: '现价颜色', setter: 'color', order: 5 },
  ],
  editor: {
    scaffold: { type: 'price', props: { price: '¥59', prefix: '券后', originalPrice: '¥89', size: 20, color: '#ff4d4f' } },
  },
};
