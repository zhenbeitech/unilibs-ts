import type { ComponentManifest } from '../types.js';

export const textManifest: ComponentManifest = {
  type: 'text',
  version: '1.0.0',
  name: '文本',
  category: 'basic',
  description: '标题/正文文本',
  capabilities: { children: false, style: ['color', 'fontSize', 'fontWeight', 'textAlign', 'padding'] },
  propsSchema: {
    type: 'object',
    required: ['text'],
    properties: {
      text: { type: 'string', default: '', description: '文本内容' },
      color: { type: 'string', default: '#333333', description: '文字颜色' },
      fontSize: { type: 'integer', minimum: 10, maximum: 32, default: 14, description: '字号(px)' },
      fontWeight: { type: 'string', enum: ['normal', 'bold'], default: 'normal', description: '字重' },
      align: { type: 'string', enum: ['left', 'center', 'right'], default: 'left', description: '对齐' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'text', label: '文本', setter: 'textarea', order: 1 },
    { prop: 'color', label: '颜色', setter: 'color', order: 2 },
    { prop: 'fontSize', label: '字号', setter: 'number', order: 3 },
    {
      prop: 'fontWeight',
      label: '字重',
      setter: 'enum',
      options: [
        { label: '常规', value: 'normal' },
        { label: '加粗', value: 'bold' },
      ],
      order: 4,
    },
    {
      prop: 'align',
      label: '对齐',
      setter: 'enum',
      options: [
        { label: '左', value: 'left' },
        { label: '中', value: 'center' },
        { label: '右', value: 'right' },
      ],
      order: 5,
    },
  ],
  editor: { scaffold: { type: 'text', props: { text: '文本内容' } } },
};
