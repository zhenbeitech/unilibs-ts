import type { ComponentManifest } from '../types.js';

export const noticeBarManifest: ComponentManifest = {
  type: 'notice-bar',
  version: '1.0.0',
  name: '通知栏',
  category: 'activity',
  description: '活动页顶部的公告/提醒条（单行）',
  capabilities: { children: false, style: [] },
  propsSchema: {
    type: 'object',
    required: ['text'],
    properties: {
      text: { type: 'string', maxLength: 120, description: '通知文案' },
      backgroundColor: { type: 'string', default: '#fff7e6', description: '背景色' },
      color: { type: 'string', default: '#d46b08', description: '文字色' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'text', label: '通知文案', setter: 'textarea', order: 1 },
    { prop: 'backgroundColor', label: '背景色', setter: 'color', order: 2 },
    { prop: 'color', label: '文字色', setter: 'color', order: 3 },
  ],
  editor: {
    scaffold: {
      type: 'notice-bar',
      props: { text: '活动期间全场 8 折，先到先得！', backgroundColor: '#fff7e6', color: '#d46b08' },
    },
  },
};
