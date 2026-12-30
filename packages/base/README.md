# @zhenbei/unilibs-base

unilibs TS 通用基座：零依赖的基础原语，任何层可安全依赖。

## 核心导出一览

| 导出 | 说明 |
|---|---|
| `transformBigIntToString(obj)` | BigInt 安全序列化：把对象中的 BigInt 递归转为字符串（`JSON.stringify` 前置处理） |
| `parseFlexTime(value)` | 宽松 ISO-8601 时间解析：容忍多种常见写法，解析失败返回 `null` |
| `toIsoString(value)` | Date → ISO-8601 字符串 |
| `isPlainObject` / `isPlainObjectArray` / `isPlainObjectOrArray` | plain-object 判型守卫（类型收窄） |
| `toPlainObjectRecord(value)` | 任意对象 → `PlainObject`（`Record<string, unknown>`） |
| `SnowflakeIdGenerator` | 雪花 ID 生成器（可配 worker/datacenter 等 options） |
| `newUuid()` | UUID 生成 |

## 用法示例

```ts
import { parseFlexTime, SnowflakeIdGenerator, transformBigIntToString } from '@zhenbei/unilibs-base';

const at = parseFlexTime('2026-10-12 08:00:00'); // 宽松解析 → Date | null

const gen = new SnowflakeIdGenerator();
const id = gen.nextId(); // 雪花 ID

const safe = transformBigIntToString({ count: 10n }); // { count: '10' }，可直接 JSON.stringify
```

## 0.10

This package includes the former portable utilities, including data transformations, AppError, logging, in-memory storage and plugins. UUID generation defaults to Web Crypto. Hosts without Web Crypto can inject a UUID source into newUuid.
