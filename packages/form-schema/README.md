# @zhenbei/unilibs-form-schema

FSML 表单 schema 与 ajv 校验：表单 JSON 协议正本、逻辑条件求值与提交校验。

## 核心导出

- `FORM_DSL_BASE`：FSML schema `$id` 命名空间（`https://zhenbei.tech/schemas/fsml`）；
- `validateFormDsl` / `validateFormDslSchemaOnly`：整表校验；
- `validateSubmission` / `compileAnswerSchema`：提交数据校验；
- `evaluateLogicCondition` / `isElementVisible`：显隐逻辑求值；
- `normalizeFormDsl`：表单 JSON 规整。

从 0.9.0 迁移时，请把以旧标识注册的 schema 和外部 `$ref` 同步更新为
`https://zhenbei.tech/schemas/fsml/form-dsl/1.0`。表单的 `schemaVersion` 和校验规则保持不变。

## 最小用法

```ts
import { validateFormDsl, validateSubmission } from '@zhenbei/unilibs-form-schema';

validateFormDsl(formJson);
validateSubmission(formJson, answers);
```
