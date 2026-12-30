# @zhenbei/unilibs-rest-client

REST 标准协议包（浏览器和 Node.js 服务共用的查询构造与响应解析）：problem+json 错误解析 +
分页/游标/计数信封 + `q`/`filter`/`page`/`size`/`sort` 列表查询装配。

## 核心导出

- `parseProblem` / `PROBLEM_CODES` / `isUnauthorizedProblem`：problem+json 错误面；
- `buildListQuery`：列表查询参数装配（q/filter/page/size/sort）；
- `clampPage` / `clampSize` / `hasNextPage` / `isPageResult` / `isCursorPage`：分页信封守卫与工具；
- ProTable 转换已移至 `@zhenbei/unilibs-antd-patterns`。

## 最小用法

```ts
import { buildListQuery, parseProblem } from '@zhenbei/unilibs-rest-client';

const params = buildListQuery({ page: 1, size: 20, filter: 'status==active' });
const problem = parseProblem(errorBody);
```
