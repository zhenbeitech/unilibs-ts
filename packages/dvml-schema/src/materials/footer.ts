import type { ComponentManifest } from '../types.js';

export const footerManifest: ComponentManifest = {
  type: 'footer',
  version: '1.0.0',
  name: '页脚',
  category: 'corporate',
  description: '页脚版权条（企业名 + 备案/版权文案）',
  capabilities: { children: false, style: [] },
  propsSchema: {
    type: 'object',
    properties: {
      company: { type: 'string', maxLength: 48, description: '企业名（第一行）' },
      text: { type: 'string', maxLength: 120, description: '版权/备案文案（第二行）' },
      backgroundColor: { type: 'string', default: '#f6f7f9', description: '背景色' },
      color: { type: 'string', default: '#9aa3ad', description: '文字色' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'company', label: '企业名', setter: 'string', order: 1 },
    { prop: 'text', label: '版权/备案文案', setter: 'string', order: 2 },
    { prop: 'backgroundColor', label: '背景色', setter: 'color', order: 3 },
    { prop: 'color', label: '文字色', setter: 'color', order: 4 },
  ],
  editor: {
    scaffold: {
      type: 'footer',
      props: { company: '企业名称', text: '© 2026 All Rights Reserved', backgroundColor: '#f6f7f9', color: '#9aa3ad' },
    },
  },
};
