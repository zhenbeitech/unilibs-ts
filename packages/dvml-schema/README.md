# @zhenbei/unilibs-dvml-schema

DVML schema 定义与 ajv 校验：页面 JSON / 物料 manifest 的协议正本与校验器编译。

## 核心导出

- `DVML_SCHEMA_BASE`：DVML schema `$id` 命名空间（公开制品命名空间，勿改）；
- `validatePageJson` / `validateManifestJson`：页面与物料清单校验；
- `compilePropsValidator`：按物料类型编译 props 校验器；
- `BUILTIN_MATERIALS`：内置物料清单（manifest + 默认 props）；
- `portalHomeExample`：示例页面 JSON。

## 最小用法

```ts
import { portalHomeExample, validatePageJson } from '@zhenbei/unilibs-dvml-schema';

const result = validatePageJson(portalHomeExample);
if (!result.ok) console.error(result.issues);
```
