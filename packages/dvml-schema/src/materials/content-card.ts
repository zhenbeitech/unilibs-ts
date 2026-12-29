import type { ComponentManifest } from '../types.js';

/**
 * content-card：内容卡片的静态形态（置顶推荐等）。动态列表请用 content-list；
 * 点击行为经 events.tap 配 Action DSL（V1 五动作）。
 */
export const contentCardManifest: ComponentManifest = {
  type: 'content-card',
  version: '1.0.0',
  name: '内容卡片',
  category: 'business',
  description: '图文卡片（标题/摘要/封面），可配点击动作',
  capabilities: { children: false, events: ['tap'], style: ['margin', 'radius', 'background'] },
  propsSchema: {
    type: 'object',
    required: ['title'],
    properties: {
      title: { type: 'string', default: '内容标题', description: '标题' },
      summary: { type: 'string', default: '', description: '摘要' },
      coverUrl: { type: 'string', default: '', description: '封面 URL(http/https)' },
      coverHeight: { type: 'integer', minimum: 60, maximum: 400, default: 120, description: '封面高度(px)' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'title', label: '标题', setter: 'string', order: 1 },
    { prop: 'summary', label: '摘要', setter: 'textarea', order: 2 },
    { prop: 'coverUrl', label: '封面', setter: 'image', order: 3 },
    { prop: 'coverHeight', label: '封面高度(px)', setter: 'number', order: 4 },
    // events.tap：Action DSL 复合 setter（prop 约定以 events. 前缀寻址非 props 字段）
    { prop: 'events.tap', label: '点击动作', setter: 'action', group: '事件', order: 5 },
  ],
  editor: {
    scaffold: { type: 'content-card', props: { title: '内容标题', summary: '', coverUrl: '' } },
  },
};
