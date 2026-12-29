# @zhenbei/unilibs-design-tokens

设计令牌 L0：tone 语义（primary/success/warning/error/neutral/info/purple）与
`defineTokens` 组合 API——**结构归库、取值归宿主**（默认色板是中性占位）。

## 核心导出

- `palette`：中性默认色板（`PaletteShape` 结构契约）；
- `toneColors` / `toneWeakColors`：由色板派生的 tone 语义色；
- `spacing` / `radius` / `fontSize`：密度与形态刻度；
- `defineTokens(paletteOverrides?)`：以宿主色板覆写组合令牌。

## 最小用法

```ts
import { defineTokens } from '@zhenbei/unilibs-design-tokens';

const tokens = defineTokens({ primary: '#5a78f0' }); // 宿主品牌色覆写
```
