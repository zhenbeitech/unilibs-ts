import type { ComponentManifest } from '../types.js';

export const buyBarManifest: ComponentManifest = {
  type: 'buy-bar',
  version: '1.0.0',
  name: '购买栏',
  category: 'ecommerce',
  description: '详情页底部操作条：价格区 + 加购/购买双按钮（点击动作经 Action DSL 配置）',
  capabilities: { children: false, events: ['click'], style: [] },
  propsSchema: {
    type: 'object',
    properties: {
      price: { type: 'string', maxLength: 16, default: '', description: '价格（可选展示）' },
      pricePrefix: { type: 'string', maxLength: 6, description: '价格前缀（如 券后）' },
      secondaryText: { type: 'string', maxLength: 6, default: '加入购物车', description: '次按钮文案' },
      primaryText: { type: 'string', maxLength: 6, default: '立即购买', description: '主按钮文案' },
      color: { type: 'string', default: '#ff4d4f', description: '主题色' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'price', label: '价格（可选）', setter: 'string', order: 1 },
    { prop: 'pricePrefix', label: '价格前缀', setter: 'string', order: 2 },
    { prop: 'secondaryText', label: '次按钮文案', setter: 'string', order: 3 },
    { prop: 'primaryText', label: '主按钮文案', setter: 'string', order: 4 },
    { prop: 'color', label: '主题色', setter: 'color', order: 5 },
    { prop: 'events.tap', label: '点击动作', setter: 'action', group: '事件', order: 6 },
  ],
  editor: {
    scaffold: {
      type: 'buy-bar',
      props: { price: '¥59', pricePrefix: '券后', secondaryText: '加入购物车', primaryText: '立即购买', color: '#ff4d4f' },
    },
  },
};
