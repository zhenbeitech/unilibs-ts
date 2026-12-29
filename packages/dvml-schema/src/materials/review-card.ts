import type { ComponentManifest } from '../types.js';

export const reviewCardManifest: ComponentManifest = {
  type: 'review-card',
  version: '1.0.0',
  name: '评价卡',
  category: 'ecommerce',
  description: '买家评价：头像 + 昵称 + 星级 + 评价内容',
  capabilities: { children: false, events: ['click'], style: ['margin', 'radius', 'background'] },
  propsSchema: {
    type: 'object',
    required: ['nickname', 'content'],
    properties: {
      avatar: { type: 'string', maxLength: 512, description: '头像(http/https，可选)' },
      nickname: { type: 'string', maxLength: 20, description: '昵称' },
      rating: { type: 'number', minimum: 0, maximum: 5, default: 5, description: '星级(0-5)' },
      content: { type: 'string', maxLength: 200, description: '评价内容' },
      timeText: { type: 'string', maxLength: 16, description: '时间文案（可选，如 3天前）' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'avatar', label: '头像', setter: 'image', order: 1 },
    { prop: 'nickname', label: '昵称', setter: 'string', order: 2 },
    { prop: 'rating', label: '星级(0-5)', setter: 'number', order: 3 },
    { prop: 'content', label: '评价内容', setter: 'textarea', order: 4 },
    { prop: 'timeText', label: '时间文案', setter: 'string', order: 5 },
    { prop: 'events.tap', label: '点击动作', setter: 'action', group: '事件', order: 6 },
  ],
  editor: {
    scaffold: {
      type: 'review-card',
      props: { avatar: '', nickname: '张**', rating: 5, content: '质量很好，物流很快，值得回购。', timeText: '3天前' },
    },
  },
};
