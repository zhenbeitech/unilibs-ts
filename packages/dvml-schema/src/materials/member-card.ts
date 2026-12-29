import type { ComponentManifest } from '../types.js';

export const memberCardManifest: ComponentManifest = {
  type: 'member-card',
  version: '1.0.0',
  name: '会员卡',
  category: 'ecommerce',
  description: '会员开通横条（标题 + 说明 + 开通按钮，点击动作经 Action DSL 配置）',
  capabilities: { children: false, events: ['click'], style: ['margin', 'radius'] },
  propsSchema: {
    type: 'object',
    required: ['title'],
    properties: {
      title: { type: 'string', maxLength: 16, description: '标题（如 PLUS 会员）' },
      subtitle: { type: 'string', maxLength: 32, description: '说明（如 下单立减 · 专属折扣）' },
      buttonText: { type: 'string', maxLength: 6, default: '立即开通', description: '按钮文案' },
      color: { type: 'string', default: '#1f1f27', description: '底色' },
      accent: { type: 'string', default: '#f7c873', description: '点缀色（标题/按钮）' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'title', label: '标题', setter: 'string', order: 1 },
    { prop: 'subtitle', label: '说明', setter: 'string', order: 2 },
    { prop: 'buttonText', label: '按钮文案', setter: 'string', order: 3 },
    { prop: 'color', label: '底色', setter: 'color', order: 4 },
    { prop: 'accent', label: '点缀色', setter: 'color', order: 5 },
    { prop: 'events.tap', label: '点击动作', setter: 'action', group: '事件', order: 6 },
  ],
  editor: {
    scaffold: {
      type: 'member-card',
      props: { title: 'PLUS 会员', subtitle: '下单立减 · 每月专属券', buttonText: '立即开通', color: '#1f1f27', accent: '#f7c873' },
    },
  },
};
