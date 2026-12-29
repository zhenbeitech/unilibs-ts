import type { ComponentManifest } from '../types.js';

export const statRowManifest: ComponentManifest = {
  type: 'stat-row',
  version: '1.0.0',
  name: '数据行',
  category: 'corporate',
  description: '数字亮点行（成立年限 / 服务客户数 / 好评率），均分布局',
  capabilities: { children: false, style: ['margin'] },
  propsSchema: {
    type: 'object',
    required: ['stats'],
    properties: {
      stats: {
        type: 'array',
        minItems: 1,
        maxItems: 4,
        items: {
          type: 'object',
          required: ['value', 'label'],
          properties: {
            value: { type: 'string', maxLength: 12, description: '数值（如 500+）' },
            label: { type: 'string', maxLength: 12, description: '说明（如 服务客户）' },
          },
          additionalProperties: false,
        },
        description: '数据项',
      },
      color: { type: 'string', default: '#1677ff', description: '数值色' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    {
      prop: 'stats',
      label: '数据项',
      setter: 'array',
      itemFields: [
        { prop: 'value', label: '数值', setter: 'string' },
        { prop: 'label', label: '说明', setter: 'string' },
      ],
      order: 1,
    },
    { prop: 'color', label: '数值色', setter: 'color', order: 2 },
  ],
  editor: {
    scaffold: {
      type: 'stat-row',
      props: {
        stats: [
          { value: '8年', label: '行业深耕' },
          { value: '500+', label: '服务客户' },
          { value: '98%', label: '好评率' },
        ],
        color: '#1677ff',
      },
    },
  },
};
