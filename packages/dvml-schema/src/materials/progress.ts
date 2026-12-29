import type { ComponentManifest } from '../types.js';

export const progressManifest: ComponentManifest = {
  type: 'progress',
  version: '1.0.0',
  name: '进度条',
  category: 'basic',
  description: '水平进度条（名额已抢、任务完成度）',
  capabilities: { children: false, style: ['margin'] },
  propsSchema: {
    type: 'object',
    required: ['percent'],
    properties: {
      percent: { type: 'integer', minimum: 0, maximum: 100, default: 0, description: '进度（0-100）' },
      color: { type: 'string', default: '#1677ff', description: '进度色' },
      trackColor: { type: 'string', default: '#eef0f3', description: '轨道色' },
      height: { type: 'integer', minimum: 4, maximum: 24, default: 8, description: '条高(px)' },
      showText: { type: 'boolean', default: true, description: '右侧显示百分比' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'percent', label: '进度（%）', setter: 'number', order: 1 },
    { prop: 'color', label: '进度色', setter: 'color', order: 2 },
    { prop: 'trackColor', label: '轨道色', setter: 'color', order: 3 },
    { prop: 'height', label: '条高(px)', setter: 'number', order: 4 },
    { prop: 'showText', label: '显示百分比', setter: 'boolean', order: 5 },
  ],
  editor: {
    scaffold: { type: 'progress', props: { percent: 68, color: '#1677ff', trackColor: '#eef0f3', height: 8, showText: true } },
  },
};
