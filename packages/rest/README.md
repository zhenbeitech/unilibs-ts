# @zhenbei/unilibs-rest

Portable REST contracts, page builders and RSQL parsing. This package has no framework or runtime dependencies.

```ts
import { Pages, parseRsql } from '@zhenbei/unilibs-rest';

const page = Pages.of([{ id: 1 }], 1, 1, 20);
const predicate = parseRsql('status==active', { selectors: { status: {} } });
```

Use `pagination.page` for the current page. Use `@zhenbei/unilibs-rest-client` to build filters or parse responses. NestJS filters, DTOs, outbound requests and Prisma helpers moved to `@zhenbei/unilibs-rest-nest` in 0.10.
