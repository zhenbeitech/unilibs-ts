import type { ComponentManifest } from '../types.js';

export const couponManifest: ComponentManifest = {
  type: 'coupon',
  version: '1.0.0',
  name: '优惠券',
  category: 'activity',
  description: '活动领券卡（面额 + 门槛 + 领取按钮，点击动作经 Action DSL 配置）',
  capabilities: { children: false, events: ['click'], style: ['margin'] },
  propsSchema: {
    type: 'object',
    required: ['amount'],
    properties: {
      amount: { type: 'string', maxLength: 12, description: '面额（如 ¥50 / 5折）' },
      title: { type: 'string', maxLength: 24, description: '券名' },
      condition: { type: 'string', maxLength: 32, description: '使用门槛（如 满199可用）' },
      buttonText: { type: 'string', maxLength: 8, default: '立即领取', description: '按钮文案' },
      color: { type: 'string', default: '#ff4d4f', description: '主题色' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'amount', label: '面额', setter: 'string', order: 1 },
    { prop: 'title', label: '券名', setter: 'string', order: 2 },
    { prop: 'condition', label: '使用门槛', setter: 'string', order: 3 },
    { prop: 'buttonText', label: '按钮文案', setter: 'string', order: 4 },
    { prop: 'color', label: '主题色', setter: 'color', order: 5 },
    { prop: 'events.tap', label: '点击动作', setter: 'action', group: '事件', order: 6 },
  ],
  editor: {
    scaffold: {
      type: 'coupon',
      props: { amount: '¥50', title: '新人专享券', condition: '满 199 元可用', buttonText: '立即领取', color: '#ff4d4f' },
    },
  },
};
