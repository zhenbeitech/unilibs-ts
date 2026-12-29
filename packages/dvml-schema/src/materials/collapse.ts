import type { ComponentManifest } from '../types.js';

export const collapseManifest: ComponentManifest = {
  type: 'collapse',
  version: '1.0.0',
  name: '折叠面板',
  category: 'basic',
  description: '可展开收起的问题/说明组（FAQ、活动规则详情）',
  capabilities: { children: false, style: ['margin'] },
  propsSchema: {
    type: 'object',
    required: ['items'],
    properties: {
      items: {
        type: 'array',
        maxItems: 10,
        items: {
          type: 'object',
          required: ['title', 'content'],
          properties: {
            title: { type: 'string', maxLength: 32, description: '标题' },
            content: { type: 'string', maxLength: 500, description: '内容' },
          },
          additionalProperties: false,
        },
        description: '面板项',
      },
    },
    additionalProperties: false,
  },
  uiSchema: [
    {
      prop: 'items',
      label: '面板项',
      setter: 'array',
      itemFields: [
        { prop: 'title', label: '标题', setter: 'string' },
        { prop: 'content', label: '内容', setter: 'textarea' },
      ],
      order: 1,
    },
  ],
  editor: {
    scaffold: {
      type: 'collapse',
      props: {
        items: [
          { title: '如何参与活动？', content: '点击页面中的领取按钮即可参与。' },
          { title: '奖品什么时候发放？', content: '活动结束后 7 个工作日内统一发放。' },
        ],
      },
    },
  },
};
