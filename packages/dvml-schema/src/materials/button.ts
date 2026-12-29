import type { ComponentManifest } from '../types.js';

export const buttonManifest: ComponentManifest = {
  type: 'button',
  version: '1.0.0',
  name: '按钮',
  category: 'basic',
  description: '行动按钮（点击动作经 Action DSL 配置）',
  capabilities: { children: false, events: ['click'], style: ['margin'] },
  propsSchema: {
    type: 'object',
    required: ['text'],
    properties: {
      text: { type: 'string', default: '按钮', description: '按钮文字' },
      variant: {
        type: 'string',
        enum: ['primary', 'default', 'plain'],
        default: 'primary',
        description: '样式',
      },
      size: { type: 'string', enum: ['large', 'medium', 'small'], default: 'medium', description: '尺寸' },
      disabled: { type: 'boolean', default: false, description: '禁用' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'text', label: '按钮文字', setter: 'string', order: 1 },
    {
      prop: 'variant',
      label: '样式',
      setter: 'enum',
      options: [
        { label: '主色', value: 'primary' },
        { label: '默认', value: 'default' },
        { label: '素面', value: 'plain' },
      ],
      order: 2,
    },
    {
      prop: 'size',
      label: '尺寸',
      setter: 'enum',
      options: [
        { label: '大', value: 'large' },
        { label: '中', value: 'medium' },
        { label: '小', value: 'small' },
      ],
      order: 3,
    },
    { prop: 'disabled', label: '禁用', setter: 'boolean', order: 4 },
    // events.tap：Action DSL 复合 setter（prop 约定以 events. 前缀寻址非 props 字段）
    { prop: 'events.tap', label: '点击动作', setter: 'action', group: '事件', order: 5 },
  ],
  editor: { scaffold: { type: 'button', props: { text: '按钮' } } },
};
