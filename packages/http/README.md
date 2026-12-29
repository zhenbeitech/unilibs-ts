# @zhenbei/unilibs-http

`HttpAdapter` 核心包：fetch 平台标准实现 + 401 单飞刷新 + token 存储 + SSE 帧解析。
零第三方传输依赖（ky 见 `@zhenbei/unilibs-http-ky`、Taro 见 `@zhenbei/unilibs-http-taro`）。

## 核心导出

- `FetchHttpAdapter`：基于 `globalThis.fetch` 的标准实现（超时/重试契约）；
- `createAuthHooks`：鉴权钩子装配（beforeRequest 注入 Bearer、401 单飞刷新 + 一次重试）；
- `LocalTokenStorage`：localStorage token 存储层（键名经构造参数注入）；
- `TokenStorage` / `TokenManager`：token 存取与主动刷新契约；
- `consumeSseStream`：SSE 帧解析（按 `\n\n` 切帧、`data:` 行 JSON 派发）。

## 最小用法

```ts
import { FetchHttpAdapter } from '@zhenbei/unilibs-http';

const adapter = new FetchHttpAdapter({ baseUrl: 'https://example.org' });
const page = await adapter.get('/items', { page: 1, size: 20 });
```

浏览器默认使用 window.localStorage。Node.js 或 SSR 调用方使用 LocalTokenStorage 时需显式传入存储实现，按会话隔离。
