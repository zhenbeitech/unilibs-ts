import type { ComponentManifest } from '../types.js';

export const bulletListManifest: ComponentManifest = {
  type: 'bullet-list',
  version: '1.0.0',
  name: '列表',
  category: 'basic',
  description: '有序/无序条目列表（活动规则、服务承诺）',
  capabilities: { children: false, style: ['margin'] },
  propsSchema: {
    type: 'object',
    required: ['items'],
    properties: {
      items: {
        type: 'array',
        maxItems: 20,
        items: { type: 'string', maxLength: 100 },
        description: '条目文案',
      },
      ordered: { type: 'boolean', default: false, description: '有序编号' },
      color: { type: 'string', default: '#333333', description: '文字色' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'items', label: '条目（每项一条）', setter: 'array', order: 1 },
    { prop: 'ordered', label: '有序编号', setter: 'boolean', order: 2 },
    { prop: 'color', label: '文字色', setter: 'color', order: 3 },
  ],
  editor: {
    scaffold: {
      type: 'bullet-list',
      props: { items: ['活动最终解释权归主办方所有', '奖品发放后不可转让'], ordered: false, color: '#333333' },
    },
  },
};
