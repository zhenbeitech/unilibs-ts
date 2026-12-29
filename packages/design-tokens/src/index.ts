/**
 * L0 设计令牌（平台无关）：console / Taro user / 将来 RN 共用的唯一样式语义源。
 * 只有值，没有组件；平台 kit 与 Tailwind 主题从这里取值。
 */

/** 语义色调（业务状态映射的目标色键；平台 kit 决定各 tone 的具体呈现） */
export type Tone = 'primary' | 'success' | 'warning' | 'error' | 'neutral' | 'info' | 'purple';

/** 基础色板（与 console antd 主题/两端 tailwind 用值对齐） */
export const palette = {
  brand: '#5a78f0',
  brandWeak: '#f5f7ff',
  success: '#52c41a',
  successWeak: '#f0fbe8',
  warning: '#faad14',
  warningWeak: '#fdf6e7',
  error: '#c0483d',
  errorWeak: '#fdeeed',
  info: '#1677ff',
  infoWeak: '#e8f3ff',
  purple: '#7c5cd6',
  purpleWeak: '#f3effc',
  neutral: '#8c8c8c',
  neutralWeak: '#f5f5f5',
  textPrimary: 'rgba(0, 0, 0, 0.88)',
  textSecondary: 'rgba(0, 0, 0, 0.65)',
  textTertiary: 'rgba(0, 0, 0, 0.45)',
  border: '#e5e7eb',
  surface: '#ffffff',
  surfaceMuted: '#f7f8fa',
} as const;

/** 色板形状（产品覆盖层用 Partial<PaletteShape> 声明取值差异） */
export type PaletteShape = { [K in keyof typeof palette]: string };

/** 全部语义色调（推导顺序即导出键序） */
const TONES: ReadonlyArray<Tone> = ['primary', 'success', 'warning', 'error', 'neutral', 'info', 'purple'];

/** tone → 主色推导（primary 取 brand，其余同名键） */
function deriveToneColors(p: PaletteShape): Record<Tone, string> {
  return Object.fromEntries(TONES.map((tone) => [tone, tone === 'primary' ? p.brand : p[tone]])) as Record<Tone, string>;
}

/** tone → 弱底色推导 */
function deriveToneWeakColors(p: PaletteShape): Record<Tone, string> {
  return Object.fromEntries(TONES.map((tone) => [tone, tone === 'primary' ? p.brandWeak : p[`${tone}Weak` as keyof PaletteShape]])) as Record<Tone, string>;
}

/** 色调 → 主色（kit 用它映射组件主视觉；家族默认色板的推导结果） */
export const toneColors: Record<Tone, string> = deriveToneColors(palette);

/** 色调 → 弱底色（标签/提示条底色；家族默认色板的推导结果） */
export const toneWeakColors: Record<Tone, string> = deriveToneWeakColors(palette);

/** 间距（px，4 的倍数） */
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** 圆角（px） */
export const radius = { sm: 6, md: 8, lg: 12, full: 999 } as const;

/** 字号（px） */
export const fontSize = { xs: 11, sm: 12, md: 13, lg: 14, xl: 16, xxl: 20 } as const;

/**
 * 产品侧令牌组合（结构/取值分层）：tone 语义、色板形状、推导规则与刻度表留在本包，
 * 产品只声明色板取值差异（Partial<PaletteShape>），toneColors/toneWeakColors 随覆盖
 * 重推导，未覆盖键沿用家族默认值。刻度表与通用预设由产品侧直接 re-export 复用。
 */
export function defineTokens(paletteOverrides: Partial<PaletteShape> = {}) {
  const merged: PaletteShape = { ...palette, ...paletteOverrides };
  return {
    palette: merged,
    toneColors: deriveToneColors(merged),
    toneWeakColors: deriveToneWeakColors(merged),
  };
}
