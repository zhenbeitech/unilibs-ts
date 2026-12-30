# @zhenbei/unilibs-testing

REST API 标准的契约断言器与跨语言 golden fixtures：把信封/错误体形状钉死，
防多语言实现漂移。

## 核心导出一览

| 导出 | 说明 |
|---|---|
| `assertPageResultEnvelope(value, label?)` | 分页信封形状断言：`{data, pagination{total,size,page,pages}}`、`pages = ⌈total/size⌉`、`page ≥ 1`；违反即抛错 |
| `assertStandardErrorBody(value, label?)` | Problem 错误体断言，检查 status、字符串 code、时间戳和可选扩展字段 |

## Golden fixtures（契约）

`fixtures/*.golden.json` 是**契约**而非测试数据：跨语言共享的信封/错误体 wire 形状
正本。改动 wire 形状必须**先改 fixtures**，再改实现与测试。

- `page-result.golden.json` —— 分页信封
- `error-body.golden.json` —— 统一错误体
- `rsql-conformance.golden.json` —— RSQL 一致性向量

fixtures 经子路径口分发：`@zhenbei/unilibs-testing/fixtures/<name>.json`。

## 用法示例

```ts
import { assertPageResultEnvelope, assertStandardErrorBody } from '@zhenbei/unilibs-testing';
import pageResultGolden from '@zhenbei/unilibs-testing/fixtures/page-result.golden.json';

const resp = await fetch('/api/v1/customers?page=1&size=20');
const body = await resp.json();
assertPageResultEnvelope(body, 'GET /customers'); // 形状违约立即抛错
assertStandardErrorBody(errorBody, 'error body');
```
