import { portalHomeExample } from '@zhenbei/unilibs-dvml-schema';
import { describe, expect, it } from 'vitest';

import { normalizePage } from './normalizer.js';
import { createBuiltinMaterialRegistry } from './registry.js';

const registry = createBuiltinMaterialRegistry();

describe('Normalizer（原方案 §35）', () => {
  it('补缺失 id / props 默认值 / 容器空 children', () => {
    const page = normalizePage(
      {
        schemaVersion: '1.0',
        page: {
          id: 'p1',
          name: '活动页',
          root: {
            id: 'root',
            type: 'page',
            children: [{ id: '', type: 'text', props: { text: 'hi' } }, { id: 'c2', type: 'container' }],
          },
        },
      },
      registry,
    );

    const text = page.page.root.children![0]!;
    expect(text.id).not.toBe(''); // 空串 id 被重新生成
    expect(text.props).toEqual({ text: 'hi', color: '#333333', fontSize: 14, fontWeight: 'normal', align: 'left' });

    const container = page.page.root.children![1]!;
    expect(container.children).toEqual([]);
    expect(container.props).toEqual({ direction: 'column', gap: 8, padding: 0 });
  });

  it('示例页 normalize 后语义不变、props 补齐默认', () => {
    const page = normalizePage(portalHomeExample, registry);
    const banner = page.page.root.children![0]!;
    expect(banner.type).toBe('banner');
    expect(banner.props!['radius']).toBe(0); // propsSchema default 补齐
    expect(page.page.id).toBe('portal-home');
  });

  it('缺 page.root 直接抛错（调用方应先 validate）', () => {
    expect(() => normalizePage({ schemaVersion: '1.0' }, registry)).toThrow();
  });
});
