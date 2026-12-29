import type { ComponentManifest } from '../types.js';

export const imageTextManifest: ComponentManifest = {
  type: 'image-text',
  version: '1.0.0',
  name: '图文简介',
  category: 'corporate',
  description: '图 + 标题 + 段落的介绍块（企业站「关于我们」/业务介绍）',
  capabilities: { children: false, events: ['click'], style: ['radius'] },
  propsSchema: {
    type: 'object',
    properties: {
      src: { type: 'string', maxLength: 512, description: '图片地址(http/https)' },
      title: { type: 'string', maxLength: 32, description: '标题' },
      summary: { type: 'string', maxLength: 200, description: '段落文字' },
      direction: {
        type: 'string',
        enum: ['left', 'right'],
        default: 'left',
        description: '图在左/右',
      },
      radius: { type: 'integer', minimum: 0, maximum: 48, default: 8, description: '图片圆角(px)' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'src', label: '图片', setter: 'image', order: 1 },
    { prop: 'title', label: '标题', setter: 'string', order: 2 },
    { prop: 'summary', label: '段落文字', setter: 'textarea', order: 3 },
    {
      prop: 'direction',
      label: '图片位置',
      setter: 'enum',
      options: [
        { label: '左侧', value: 'left' },
        { label: '右侧', value: 'right' },
      ],
      order: 4,
    },
    { prop: 'radius', label: '图片圆角(px)', setter: 'number', order: 5 },
    { prop: 'events.tap', label: '点击动作', setter: 'action', group: '事件', order: 6 },
  ],
  editor: {
    scaffold: {
      type: 'image-text',
      props: { src: '', title: '关于我们', summary: '一句话介绍企业的主营业务与优势。', direction: 'left', radius: 8 },
    },
  },
};
