import { describe, expect, it } from 'vitest';

import { defineTokens, fontSize, palette, radius, spacing, toneColors, toneWeakColors } from './index.js';
import type { Tone } from './index.js';

describe('design-tokens', () => {
  it('色调表覆盖全部 Tone 且主色/弱底色一一对应', () => {
    const tones: Array<Tone> = ['primary', 'success', 'warning', 'error', 'neutral', 'info', 'purple'];
    expect(Object.keys(toneColors)).toEqual(tones);
    expect(Object.keys(toneWeakColors)).toEqual(tones);
    for (const tone of tones) {
      expect(toneColors[tone]).toMatch(/^#/);
      expect(toneWeakColors[tone]).toMatch(/^#/);
    }
  });

  it('刻度表单调且无空值', () => {
    const spacings = Object.values(spacing);
    expect(spacings).toEqual([...spacings].sort((a, b) => a - b));
    expect(Object.values(radius).every((value) => value > 0)).toBe(true);
    expect(Object.values(fontSize).every((value) => value >= 11)).toBe(true);
    expect(palette.textPrimary).toContain('0.88');
  });

  it('defineTokens：默认推导与字面导出一致；覆盖键生效、未覆盖键沿用默认', () => {
    const defaults = defineTokens();
    expect(defaults.palette).toEqual(palette);
    expect(defaults.toneColors).toEqual(toneColors);
    expect(defaults.toneWeakColors).toEqual(toneWeakColors);

    const custom = defineTokens({ brand: '#1677ff', brandWeak: '#e8f3ff' });
    expect(custom.toneColors.primary).toBe('#1677ff');
    expect(custom.toneWeakColors.primary).toBe('#e8f3ff');
    expect(custom.toneColors.success).toBe(toneColors.success);
    expect(custom.palette.error).toBe(palette.error);
  });
});
