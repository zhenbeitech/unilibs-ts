import type { ComponentManifest } from '../types.js';

export const richTextManifest: ComponentManifest = {
  type: 'rich-text',
  version: '1.0.0',
  name: '富文本',
  category: 'basic',
  description: 'HTML 片段（活动规则说明、企业介绍正文；渲染前剔除脚本类节点）',
  capabilities: { children: false, style: ['margin', 'radius'] },
  propsSchema: {
    type: 'object',
    required: ['html'],
    properties: {
      html: { type: 'string', maxLength: 20000, description: 'HTML 片段（仅限富文本标签，脚本节点会被剔除）' },
    },
    additionalProperties: false,
  },
  uiSchema: [{ prop: 'html', label: '富文本 (HTML)', setter: 'textarea', order: 1 }],
  editor: {
    scaffold: { type: 'rich-text', props: { html: '<p>这里是富文本内容，支持段落、加粗等基础排版。</p>' } },
  },
};
