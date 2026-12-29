# @zhenbei/unilibs-form-schema

FSML 表单 schema 与 ajv 校验：表单 JSON 协议正本、逻辑条件求值与提交校验。

## 核心导出

- `FORM_DSL_BASE`：FSML schema `$id` 命名空间（公开制品命名空间，勿改）；
- `validateFormDsl` / `validateFormDslSchemaOnly`：整表校验；
- `validateSubmission` / `compileAnswerSchema`：提交数据校验；
- `evaluateLogicCondition` / `isElementVisible`：显隐逻辑求值；
- `normalizeFormDsl`：表单 JSON 规整。

## 最小用法

```ts
import { validateFormDsl, validateSubmission } from '@zhenbei/unilibs-form-schema';

validateFormDsl(formJson);
validateSubmission(formJson, answers);
```
