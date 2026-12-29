# @zhenbei/unilibs-ts-rest

unilibs REST API 标准的 NestJS 执行载体：分页/游标信封、RSQL 查询协议、统一错误体、
蛇形序列化管道、OpenAPI 蛇形转换、出站 fetch 客户端。

## 模块一览（单一根入口 `.`）

| 模块 | 内容 |
|---|---|
| protocol | 分页信封与构造门面 `PageResult`/`Pages`（of/slice/all/empty/clampPage/clampSize）、`PageQuery`/`CursorPage`/`CursorQuery`、`CountResult`、排序枚举、Prisma 分页适配 |
| query | RSQL 解析器（参数化条件树）与 RSQL → Prisma `where` 转译（每资源一个 adapter） |
| error | `BusinessException`、`CustomHttpError`、全局异常过滤器（统一错误体） |
| serialize | 请求 camelCase 管道、响应 snake_case 拦截器、校验管道、枚举校验管道、FlexTime 转换、安全响应头、OpenAPI 蛇形转换 |
| client | 出站 undici fetch 客户端（出站 camelCase→snake_case、入站 snake_case→camelCase、错误统一映射 Nest 异常） |

## 用法示例

```ts
import { Pages } from '@zhenbei/unilibs-ts-rest'; // SQL 级分页：data 为当前页行，total 为全量计数
import { GlobalExceptionFilter } from '@zhenbei/unilibs-ts-rest'; // 统一错误体（全局异常过滤器）
import { ResponseSnakifyInterceptor, RequestCamelizePipe } from '@zhenbei/unilibs-ts-rest'; // wire 蛇形纪律
import { get, post, objectToQueryString } from '@zhenbei/unilibs-ts-rest'; // 出站 fetch 客户端
```

Nest 侧典型装配：全局异常过滤器 + 响应蛇形拦截器全局挂载；分页端点用 `Pages.of`
包裹查询结果；出站调用统一走 fetch 客户端（get/post/patch/put/del/objectToQueryString）。

契约形状由 `@zhenbei/unilibs-ts-testing` 的 golden fixtures 锁定，改动 wire 形状先改 fixtures。
