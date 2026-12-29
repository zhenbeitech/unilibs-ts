import type { ComponentManifest } from '../types.js';

export const searchBarManifest: ComponentManifest = {
  type: 'search-bar',
  version: '1.0.0',
  name: '搜索栏',
  category: 'ecommerce',
  description: '搜索入口（视觉占位，点击动作经 Action DSL 配置跳搜索页）',
  capabilities: { children: false, events: ['click'], style: ['margin', 'background'] },
  propsSchema: {
    type: 'object',
    properties: {
      placeholder: { type: 'string', maxLength: 24, default: '搜索商品', description: '占位文案' },
      buttonText: { type: 'string', maxLength: 4, description: '右侧按钮文案（可选）' },
      color: { type: 'string', default: '#ff4d4f', description: '按钮/主题色' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'placeholder', label: '占位文案', setter: 'string', order: 1 },
    { prop: 'buttonText', label: '按钮文案', setter: 'string', order: 2, placeholder: '留空不显示' },
    { prop: 'color', label: '主题色', setter: 'color', order: 3 },
    { prop: 'events.tap', label: '点击动作', setter: 'action', group: '事件', order: 4 },
  ],
  editor: {
    scaffold: { type: 'search-bar', props: { placeholder: '搜索商品', buttonText: '搜索', color: '#ff4d4f' } },
  },
};
