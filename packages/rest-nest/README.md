# @zhenbei/unilibs-rest-nest

NestJS integration for the portable REST protocol. Install the declared peers for NestJS, Swagger, throttling, validation, transformation and RxJS.

```ts
import { GlobalExceptionFilter, RequestCamelizePipe, ResponseSnakifyInterceptor } from '@zhenbei/unilibs-rest-nest';
import { Pages } from '@zhenbei/unilibs-rest';

app.useGlobalFilters(new GlobalExceptionFilter());
app.useGlobalPipes(new RequestCamelizePipe());
app.useGlobalInterceptors(new ResponseSnakifyInterceptor());
```

This package also provides pagination DTOs, Prisma helpers, OpenAPI transformations and an outbound undici client. The exception filter emits Problem responses. Pass a snake_case application code to BusinessException. Numeric codes fall back to the HTTP status category.
