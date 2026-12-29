# @zhenbei/unilibs-http-ky

`HttpAdapter` 的 ky v2 传输实现（`KyHttpAdapter`：5xx 自动重试、hooks 映射、401 单飞刷新）。
传输库薄包——用哪个装哪个，`@zhenbei/unilibs-http` 核心零第三方传输依赖。

## 核心导出

- `KyHttpAdapter`：基于 ky v2 的 `HttpAdapter` 实现（timeout / retry 契约与 FetchHttpAdapter 平权）。

## 最小用法

```ts
import { KyHttpAdapter } from '@zhenbei/unilibs-http-ky';

const adapter = new KyHttpAdapter({ baseUrl: 'https://example.org' });
```
