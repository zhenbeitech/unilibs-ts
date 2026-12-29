import type { ComponentManifest } from '../types.js';

export const formManifest: ComponentManifest = {
  type: 'form',
  version: '1.0.0',
  name: '表单',
  category: 'business',
  description: '内嵌收集表：按 formKey 拉取已发布表单快照并渲染，提交走公开收集接口（C 端内嵌，画布为骨架预览）',
  capabilities: { children: false, style: ['margin'] },
  propsSchema: {
    type: 'object',
    required: ['formKey'],
    properties: {
      formKey: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,62}$', description: '表单路由键（表单中心发布态）' },
      title: { type: 'string', maxLength: 32, description: '表单上方标题（可选）' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'formKey', label: '表单路由键(formKey)', setter: 'string', order: 1, placeholder: '表单中心定义的 formKey' },
    { prop: 'title', label: '标题（可选）', setter: 'string', order: 2 },
  ],
  editor: { scaffold: { type: 'form', props: { formKey: 'contact-us', title: '' } } },
};
