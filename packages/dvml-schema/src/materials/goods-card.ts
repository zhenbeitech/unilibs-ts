import type { ComponentManifest } from '../types.js';

export const goodsCardManifest: ComponentManifest = {
  type: 'goods-card',
  version: '1.0.0',
  name: '商品卡',
  category: 'ecommerce',
  description: '商品卡片：图 + 名称 + 现价/划线价 + 销量 + 角标',
  capabilities: { children: false, events: ['click'], style: ['margin', 'radius', 'background'] },
  propsSchema: {
    type: 'object',
    required: ['src', 'title', 'price'],
    properties: {
      src: { type: 'string', maxLength: 512, description: '商品图(http/https)' },
      title: { type: 'string', maxLength: 32, description: '商品名' },
      price: { type: 'string', maxLength: 16, description: '现价（如 ¥59）' },
      originalPrice: { type: 'string', maxLength: 16, description: '划线价（可选）' },
      salesText: { type: 'string', maxLength: 16, description: '销量文案（可选，如 已售300）' },
      badge: { type: 'string', maxLength: 4, description: '角标文字（可选，如 秒杀）' },
      badgeColor: { type: 'string', default: '#ff4d4f', description: '角标底色' },
      radius: { type: 'integer', minimum: 0, maximum: 24, default: 8, description: '卡片圆角(px)' },
    },
    additionalProperties: false,
  },
  uiSchema: [
    { prop: 'src', label: '商品图', setter: 'image', order: 1 },
    { prop: 'title', label: '商品名', setter: 'string', order: 2 },
    { prop: 'price', label: '现价', setter: 'string', order: 3 },
    { prop: 'originalPrice', label: '划线价', setter: 'string', order: 4 },
    { prop: 'salesText', label: '销量文案', setter: 'string', order: 5 },
    { prop: 'badge', label: '角标文字', setter: 'string', order: 6 },
    { prop: 'badgeColor', label: '角标底色', setter: 'color', order: 7 },
    { prop: 'radius', label: '卡片圆角(px)', setter: 'number', order: 8 },
    { prop: 'events.tap', label: '点击动作', setter: 'action', group: '事件', order: 9 },
  ],
  editor: {
    scaffold: {
      type: 'goods-card',
      props: {
        src: '', title: '轻量通勤伞', price: '¥59', originalPrice: '¥89',
        salesText: '已售 300', badge: '秒杀', badgeColor: '#ff4d4f', radius: 8,
      },
    },
  },
};
