# @zhenbei/unilibs-dvml-core

DVML 引擎数据内核：文档 patch / diff / apply 与物料注册表（零 React、零 UI 框架）。

## 核心导出

- `createMaterialRegistry` / `createBuiltinMaterialRegistry`：物料注册表（协议见 `@zhenbei/unilibs-dvml-schema`）；
- `applyPatch`：文档补丁应用；
- normalizer / validator：文档规整与校验；
- editor 域：`ids` / `selection` / `history` / `commands` / `document`（编辑器数据面）。

## 最小用法

```ts
import { createBuiltinMaterialRegistry } from '@zhenbei/unilibs-dvml-core';
import { applyPatch } from '@zhenbei/unilibs-dvml-core';

const registry = createBuiltinMaterialRegistry();
const result = applyPatch(pageJson, patch, registry);
```

渲染见 `@zhenbei/unilibs-dvml-renderer`。
