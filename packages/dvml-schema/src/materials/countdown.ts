import type { ComponentManifest } from '../types.js';

export const countdownManifest: ComponentManifest = {
  type: 'countdown',
  version: '1.0.0',
  name: '倒计时',
  category: 'activity',
  description: '活动截止倒计时（天/时/分/秒），到点自动归零',
  capabilities: { children: false, style: [] },
  propsSchema: {
    type: 'object',
    required: ['endAt'],
    properties: {
      endAt: {
        type: 'string',
        maxLength: 32,
        description: '截止时间（ISO 8601，如 2026-10-01T00:00:00+08:00）',
      },
      label: { type: 'string', maxLength: 16, description: '前置文案（如「距结束」，可选）' },
      accent: { type: 'string', default: '#1677ff', description: '数字块底色' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'endAt', label: '截止时间(ISO)', setter: 'string', order: 1, placeholder: '2026-10-01T00:00:00+08:00' },
    { prop: 'label', label: '前置文案', setter: 'string', order: 2, placeholder: '距结束' },
    { prop: 'accent', label: '数字块底色', setter: 'color', order: 3 },
  ],
  editor: {
    scaffold: {
      type: 'countdown',
      props: { endAt: '', label: '距结束', accent: '#1677ff' },
    },
  },
};
