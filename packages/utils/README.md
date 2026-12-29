# @zhenbei/unilibs-utils

ESM utilities for browsers, Node.js, CLIs and SDKs. No runtime dependencies or framework peers.

```ts
import { buildRsqlFilter, toQueryString, type HttpAdapter } from '@zhenbei/unilibs-utils'

export function listActive(client: HttpAdapter) {
  const filter = buildRsqlFilter([{ selector: 'status', op: 'eq', value: 'active' }])
  return client.get('/items?' + toQueryString({ filter }))
}
```

Use the package root for HTTP contracts, ApiError, RSQL and ProTable parameter mapping, data transformations, logging, object helpers and in-memory plugins. Create a plugin manager per request when storing user-specific state.

## Upgrading from 0.8

The package now ships JavaScript and declarations. Install the matching 0.9 release of all HTTP transports to keep one ApiError constructor.

- Import browser storage, clipboard, navigation, lightweight layout helpers, theme preferences, cn and createBrowserStorageAdapter from @zhenbei/unilibs-web-utils.
- Import React store hooks, layout store factories, Query helpers and ErrorHandlerConfig from @zhenbei/unilibs-runtime-kit.
- Supply application routes, role labels and tenant storage keys in the host application.
- buildRequestHeaders returns a string dictionary compatible with Fetch headers. SDKs can consume the declaration without DOM types.
