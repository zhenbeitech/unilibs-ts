import type { ComponentManifest } from '../types.js';

export const containerManifest: ComponentManifest = {
  type: 'container',
  version: '1.0.0',
  name: '容器',
  category: 'layout',
  description: '把多个物料分组排版：可设纵/横排列、间距与内边距；做卡片包裹、一段横向布局时用',
  capabilities: { children: true, style: ['padding', 'backgroundColor', 'gap'] },
  propsSchema: {
    type: 'object',
    properties: {
      direction: { type: 'string', enum: ['column', 'row'], default: 'column', description: '排列方向' },
      gap: { type: 'integer', minimum: 0, maximum: 64, default: 8, description: '子项间距(px)' },
      padding: { type: 'integer', minimum: 0, maximum: 128, default: 0, description: '内边距(px)' },
      backgroundColor: { type: 'string', description: '背景色' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    {
      prop: 'direction',
      label: '排列方向',
      setter: 'enum',
      options: [
        { label: '纵向', value: 'column' },
        { label: '横向', value: 'row' },
      ],
      order: 1,
    },
    { prop: 'gap', label: '子项间距', setter: 'number', order: 2 },
    { prop: 'padding', label: '内边距', setter: 'number', order: 3 },
    { prop: 'backgroundColor', label: '背景色', setter: 'color', order: 4 },
  ],
  editor: {
    scaffold: { type: 'container', props: { direction: 'column', gap: 8, padding: 0 }, children: [] },
  },
};
