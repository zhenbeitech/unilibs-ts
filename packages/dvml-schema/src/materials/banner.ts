import type { ComponentManifest } from '../types.js';

export const bannerManifest: ComponentManifest = {
  type: 'banner',
  version: '1.0.0',
  name: '轮播图',
  category: 'marketing',
  description: '图片轮播（propsSchema 即原方案 §9 示例协议）',
  capabilities: { children: false, style: ['margin', 'radius'] },
  propsSchema: {
    type: 'object',
    required: ['items'],
    properties: {
      items: {
        type: 'array',
        default: [],
        description: '轮播项',
        items: {
          type: 'object',
          required: ['image'],
          properties: {
            image: { type: 'string', description: '图片 URL(http/https)' },
            url: { type: 'string', description: '点击跳转 URL' },
          },
          additionalProperties: false,
        },
      },
      autoplay: { type: 'boolean', default: true, description: '自动播放' },
      interval: { type: 'integer', minimum: 1000, maximum: 30000, default: 5000, description: '切换间隔(ms)' },
      radius: { type: 'integer', minimum: 0, maximum: 48, default: 0, description: '圆角(px)' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    {
      prop: 'items',
      label: '轮播图',
      setter: 'array',
      itemFields: [
        { prop: 'image', label: '图片', setter: 'image' },
        { prop: 'url', label: '跳转链接', setter: 'string' },
      ],
      order: 1,
    },
    { prop: 'autoplay', label: '自动播放', setter: 'boolean', order: 2 },
    { prop: 'interval', label: '切换间隔(ms)', setter: 'number', order: 3 },
    { prop: 'radius', label: '圆角', setter: 'number', order: 4 },
  ],
  editor: {
    scaffold: { type: 'banner', props: { items: [], autoplay: true, interval: 5000 } },
  },
};
