import type { ComponentManifest } from '../types.js';

export const contactBarManifest: ComponentManifest = {
  type: 'contact-bar',
  version: '1.0.0',
  name: '联系栏',
  category: 'corporate',
  description: '联系我们（电话 / 地址 / 营业时间；拨号动作待 Action DSL 扩展后接入）',
  capabilities: { children: false, events: ['click'], style: [] },
  propsSchema: {
    type: 'object',
    properties: {
      phone: { type: 'string', maxLength: 24, description: '电话' },
      address: { type: 'string', maxLength: 64, description: '地址' },
      hours: { type: 'string', maxLength: 32, description: '营业时间（可选）' },
      backgroundColor: { type: 'string', default: '#f6f7f9', description: '背景色' },
      color: { type: 'string', default: '#333333', description: '文字色' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'phone', label: '电话', setter: 'string', order: 1 },
    { prop: 'address', label: '地址', setter: 'string', order: 2 },
    { prop: 'hours', label: '营业时间', setter: 'string', order: 3 },
    { prop: 'backgroundColor', label: '背景色', setter: 'color', order: 4 },
    { prop: 'color', label: '文字色', setter: 'color', order: 5 },
    { prop: 'events.tap', label: '点击动作', setter: 'action', group: '事件', order: 6 },
  ],
  editor: {
    scaffold: {
      type: 'contact-bar',
      props: {
        phone: '400-888-8888',
        address: '上海市浦东新区某某路 88 号',
        hours: '周一至周五 9:00-18:00',
        backgroundColor: '#f6f7f9',
        color: '#333333',
      },
    },
  },
};
