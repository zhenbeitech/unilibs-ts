import type { ComponentManifest } from '../types.js';

export const imageManifest: ComponentManifest = {
  type: 'image',
  version: '1.0.0',
  name: '图片',
  category: 'basic',
  description: '单图展示，src 为空时渲染占位',
  capabilities: { children: false, style: ['width', 'height', 'radius', 'margin'] },
  propsSchema: {
    type: 'object',
    required: ['src'],
    properties: {
      src: { type: 'string', default: '', description: '图片 URL(http/https)' },
      mode: {
        type: 'string',
        enum: ['aspectFill', 'aspectFit', 'widthFix'],
        default: 'aspectFill',
        description: '裁剪模式',
      },
      radius: { type: 'integer', minimum: 0, maximum: 48, default: 0, description: '圆角(px)' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'src', label: '图片', setter: 'image', order: 1 },
    {
      prop: 'mode',
      label: '裁剪模式',
      setter: 'enum',
      options: [
        { label: '填充', value: 'aspectFill' },
        { label: '完整', value: 'aspectFit' },
        { label: '宽度自适应', value: 'widthFix' },
      ],
      order: 2,
    },
    { prop: 'radius', label: '圆角', setter: 'number', order: 3 },
  ],
  editor: { scaffold: { type: 'image', props: { src: '' } } },
};
