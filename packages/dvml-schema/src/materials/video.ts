import type { ComponentManifest } from '../types.js';

export const videoManifest: ComponentManifest = {
  type: 'video',
  version: '1.0.0',
  name: '视频',
  category: 'basic',
  description: '视频播放块（mp4 等端内可播格式）',
  capabilities: { children: false, style: ['margin', 'radius'] },
  propsSchema: {
    type: 'object',
    required: ['src'],
    properties: {
      src: { type: 'string', maxLength: 512, description: '视频地址(http/https)' },
      poster: { type: 'string', maxLength: 512, description: '封面图(http/https，可选)' },
      height: { type: 'integer', minimum: 80, maximum: 480, default: 200, description: '高度(px)' },
      radius: { type: 'integer', minimum: 0, maximum: 48, default: 0, description: '圆角(px)' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'src', label: '视频地址', setter: 'string', order: 1 },
    { prop: 'poster', label: '封面图', setter: 'image', order: 2 },
    { prop: 'height', label: '高度(px)', setter: 'number', order: 3 },
    { prop: 'radius', label: '圆角(px)', setter: 'number', order: 4 },
  ],
  editor: { scaffold: { type: 'video', props: { src: '', height: 200, radius: 0 } } },
};
