import type { ComponentManifest } from '../types.js';

export const stepsManifest: ComponentManifest = {
  type: 'steps',
  version: '1.0.0',
  name: '步骤条',
  category: 'basic',
  description: '流程步骤（报名→审核→参加），current 之前的节点高亮',
  capabilities: { children: false, style: ['margin'] },
  propsSchema: {
    type: 'object',
    required: ['items'],
    properties: {
      items: {
        type: 'array',
        minItems: 2,
        maxItems: 6,
        items: { type: 'string', maxLength: 12 },
        description: '步骤名',
      },
      current: { type: 'integer', minimum: 0, maximum: 5, default: 0, description: '当前步骤（0 起）' },
      direction: {
        type: 'string',
        enum: ['horizontal', 'vertical'],
        default: 'horizontal',
        description: '排布方向',
      },
      color: { type: 'string', default: '#1677ff', description: '已到达节点色' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'items', label: '步骤（每项一条）', setter: 'array', order: 1 },
    { prop: 'current', label: '当前步骤', setter: 'number', order: 2 },
    {
      prop: 'direction',
      label: '方向',
      setter: 'enum',
      options: [
        { label: '横向', value: 'horizontal' },
        { label: '纵向', value: 'vertical' },
      ],
      order: 3,
    },
    { prop: 'color', label: '已到达色', setter: 'color', order: 4 },
  ],
  editor: {
    scaffold: {
      type: 'steps',
      props: { items: ['报名成功', '等待审核', '参加活动'], current: 1, direction: 'horizontal', color: '#1677ff' },
    },
  },
};
