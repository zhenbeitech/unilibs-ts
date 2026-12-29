import type { ComponentManifest } from '../types.js';

export const sectionTitleManifest: ComponentManifest = {
  type: 'section-title',
  version: '1.0.0',
  name: '板块标题',
  category: 'basic',
  description: '带强调条的板块标题，可带副标题与「查看更多」',
  capabilities: { children: false, style: [] },
  propsSchema: {
    type: 'object',
    required: ['title'],
    properties: {
      title: { type: 'string', maxLength: 32, description: '主标题' },
      subtitle: { type: 'string', maxLength: 64, description: '副标题（可选）' },
      moreText: { type: 'string', maxLength: 12, description: '右侧更多文案（留空不显示）' },
      accent: { type: 'string', default: '#1677ff', description: '强调条颜色' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'title', label: '主标题', setter: 'string', order: 1 },
    { prop: 'subtitle', label: '副标题', setter: 'string', order: 2 },
    { prop: 'moreText', label: '更多文案', setter: 'string', order: 3, placeholder: '如：查看更多' },
    { prop: 'accent', label: '强调条颜色', setter: 'color', order: 4 },
    // events.tap：Action DSL 复合 setter（prop 约定以 events. 前缀寻址非 props 字段）
    { prop: 'events.tap', label: '点击动作', setter: 'action', group: '事件', order: 5 },
  ],
  editor: {
    scaffold: {
      type: 'section-title',
      props: { title: '板块标题', moreText: '', accent: '#1677ff' },
    },
  },
};
