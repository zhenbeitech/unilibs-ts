# @zhenbei/unilibs-iam

unilibs IAM 认证域 kit 的 TS 实现——**契约 + local/uiam 双实现**，对位
`unilibs-go/iam` 的 `api`（冻结契约）+ `local`（本地引擎）+ `uiam`（外部
认证权威）三层。REST_API_STANDARD §九（认证与安全）在 NestJS 侧的执行载体：
认证标准「靠 import 成立，不靠审计成立」。

## Remote mode in 0.10

Install `@uiam/uiam-sdk-js@0.3.0` alongside this package when using remote authentication.
The adapter loads the SDK on demand. Local deployments do not need it.
Each SDK operation has its own token store. The SDK handles login, MFA, tenant selection, logout,
OIDC grants and user administration. Machine grants use client_secret_basic. Refresh uses
client_secret_post. Check the server client registration before upgrading.
The adapter maps responses to IamService, enforces tenant membership, handles identity projections
and verifies tokens locally using jose with the configured issuer and audience checks.
Applications can inject RemoteIdentityClient and IdentityTokenVerifier through UiamServiceOptions.
The service verifies the new access token after every refresh. Applications may also implement
IamService directly and supply it to the Nest guard.

## 导入口（0.4.0 单一导出）

| 口 | 内容 |
|---|---|
| `.`（唯一代码口） | api（冻结契约：错误体系 `IamError` + 9 哨兵 + `IamPendingError`、类型 `Identity`/`Principal`/`IamSession`/DTO、`IamService` 接口 18 方法（0.6.0 起 `refresh` 入契约）、`PermissionRegistry`、tier 守卫原语 `requireTier`/`tierMatchesPath`）+ local（本地引擎：bcrypt 凭证（bcryptjs，摘要与 Go bcrypt 互通）、opaque（UUID 会话，可吊销/滑动续期）+ HS256 JWT 双令牌、登录节流、MFA TOTP 门（0.5.0）、租户选择门（0.6.0：`TenantSelectionStore` + 一次性 `selectionToken`）、RS256 执行令牌签发材质（0.7.0：`loadRs256KeyMaterial`）、内存默认存储 `Memory*Store`）+ uiam（2026-10-12 落地：`UiamIamService`——uIAM 权威 + 宿主影子目录；登录/MFA/选租户 pending 门、refresh_token 轮换（0.6.0）、JWKS RS256 验签（jose）、机器令牌分支、权限码 fail-closed、S2S 管理面建号/改密（attributes 回传 `uiam_user_id`/`uiam_membership_id`）；`exchangeSession`/角色治理恒 501）+ facade 聚合（`createIam({mode:'local'\|'uiam', ...})`） |
| `/nest`（唯一豁免子路径） | NestJS guard 骨架：`IamAuthGuard`（Bearer 解析 → verify → Principal 挂请求）、`createIamPermissionGuard`（操作判定）、`createIamTierGuard`（受众判定）；peer 依赖 `@nestjs/common`。**不能并入根入口**——optional peer 会被桶文件架到纯 DI 消费方的装载路径上 |

## 快速上手（Local IAM）

```ts
import { PermissionRegistry, createIam } from '@zhenbei/unilibs-iam';

const registry = new PermissionRegistry();
registry.registerRole('ops', ['ticket:read', 'ticket:write']);

// 默认：local 模式 + opaque 令牌 + 内存存储（单测/本地开发开箱即用）
const iam = createIam({ local: { bcryptCost: 10 } }, { registry });

const user = await iam.register({ identifier: 'ops1', password: 'secret!', displayName: 'Ops' });
await iam.assignRoles(user.id, ['ops']);

const sess = await iam.login({ identifier: 'ops1', password: 'secret!' }); // 失败 5 次锁 15 分钟
const principal = await iam.verify(sess.token); // permissionCodes 登录时冻结
await iam.logout(sess.token); // opaque 可吊销；jwt 模式恒 no-op
```

Nest 侧鉴权链（§九）：

```ts
const authGuard = new IamAuthGuard(iam); // 全局挂载
const writeGuard = createIamPermissionGuard('ticket:write'); // 写端点叠加

@UseGuards(authGuard, writeGuard) // auth → permission 两个正交执行点
@Controller('tickets')
class TicketController { /* handler 里 getPrincipal(request) 取主体 */ }
```

## 语义要点（测试锁定的行为契约）

- **登录顺序**：空标识 400 → 节流锁定 429（正确口令也拒）→ 口令比对（失败计 1 次；
  **未命中标识不计**，防撒网灌表）→ 非活跃 403 → 签发并清零计数。未命中与口令错同为 401（不泄露存在性）。
- **权限码冻结**：注册表 ∪ 角色授权 ∪ 宿主 resolver，去重排序；opaque 在登录时冻结进会话
  （角色变更下次登录生效），jwt 验签时现解析（即时生效）。`super_admin` 免注册直取全集。
- **令牌双模式**：opaque = UUID 即会话主键（登出/全端踢出/惰性过期清理/可选滑动续期）；
  jwt = 无状态 HS256（claims：`sub/iat/exp` + `tier/tenant_code/data_scope/ptype` 空值省略，
  与 Go 侧逐字节对齐；无吊销能力）。无独立 refresh token——0.6.0 起 `refresh` 即
  opaque 会话滑动续期（同 token 返回），见下。
- **MFA 门（0.5.0）**：装配 `mfa` store 后，登录在凭证门后验 TOTP（`verifyMfa`）：
  未过门 → `PENDING_MFA` 携一次性 `mfaToken`（短时效），凭 code 换会话；secret 落库由宿主加密自持。
- **租户门（0.6.0）**：装配 `tenantSelectionStore` 后，登录在 MFA 门后按候选数分流：
  0 租户 → 会话 `tenantCode=''`（平台管理员）；1 租户 → 直接冻结；>1 → `PENDING_TENANT_SELECTION`
  携一次性 `selectionToken`（TTL 5min，`SELECTION_TOKEN_TTL_MS`）+ `availableTenants`。
  `selectTenant` 经 `resolveMembershipContext` 归属校验（未命中/停用 → 404，fail-closed）后
  冻结 `tenantCode` 签会话；token 重放/过期 → 401。未装配恒 501，绝不静默降级。
- **refresh（0.6.0）**：入 `IamService` 契约面。local = 会话存在则 touch 滑动、同 token 重建返回
  （过期/未知 → 401；无 toucher 能力则仅校验未过期）；uiam = `POST {baseUrl}/oidc/token`
  `grant_type=refresh_token`，`expires_in` → `expiresAt` 映射。
- **RS256 执行令牌（0.7.0）**：`loadRs256KeyMaterial(pem)` 装载 PKCS#8 私钥（坏 PEM → 400），
  产出 `kid`（公钥 SPKI DER 的 SHA-256 hex 前 16 位，同钥稳定）+ `publicKeyJwk`（喂宿主
  JWKS 端点，kty/n/e/kid/alg/use 齐）+ `signJwt(claims, ttlSeconds, now?)`：注入
  `iat`/`exp`（now+ttl，以注入为准），header 恒 `{alg:'RS256', typ:'JWT', kid}`，其余
  claims 透传。与 uiam JWKS 验签侧同一算法轴；会话令牌仍走 opaque/HS256 双模式。
- **信任缝**：`ensureIdentity`（外部身份 get-or-create，只回填空缺，空口令摘要身份口令登录恒 401）、
  `exchangeSession`（无密码签发，未命中 404）。两者绝不映射公开端点。
- **守卫原语**：tier 严格相等（空 tier 不匹配任何层级，fail-closed）；`tierMatchesPath` 段精确匹配
  （`/user` 不放行 `/users`）；tier 与权限码是两个独立执行点。
- **存储纪律**：自备存储把「不存在/唯一冲突」归一为 `ERR_NOT_FOUND`/`ERR_CONFLICT`
  （`normalizeStoreErr` 收敛 Prisma P2002/P2025 与各方言文案）；`IdentityStore.update` 白名单由
  TS 类型（`IdentityUpdate`）编译期收口。

## 与 unilibs-go/iam 的对位边界

已对位：api 契约全量（错误/类型/Service 18 方法/注册表/tier）、local 内核
（凭证/会话/节流/权限码/信任缝/MFA 门/租户门）、双令牌、JWT claims 键形、
uiam 模式（登录/pending 门/JWKS 验签/S2S 建号改密/refresh）。

未装配（对位 Go 侧 EIAM 扩展，待消费方出现再立项）：组织架构、机器身份/AIC、
多标识目录、空间门（`PENDING_SPACE_SELECTION` 契约已有，local 扩展不实现，预设 off）。
装配位已在引擎依赖结构中预留（Go 侧同款「未装配 → 501，绝不静默降级」纪律）。

## 依赖

- `@zhenbei/unilibs-base`（uuid）
- `bcryptjs`（纯 JS bcrypt；cost 默认 10，纯 JS 实现下重负载慎调高）
- `jose`（uiam 模式 JWKS RS256 验签；local RS256 执行令牌签发（0.7.0））
- peer（optional，仅 `/nest` 子路径）：`@nestjs/common >=9 <13`、`reflect-metadata`

## 变更记录

- **0.7.0**：RS256 执行令牌签发材质——`loadRs256KeyMaterial`（PKCS#8 私钥 PEM →
  kid + publicKeyJwk + `signJwt`；坏 PEM → 400 形态 IamError）。kid = 公钥 SPKI DER
  的 SHA-256 hex 前 16 位（同钥稳定）；`signJwt` 注入 `iat`/`exp`（now+ttl），
  header 恒 `{alg:'RS256', typ:'JWT', kid}`，其余 claims 透传。与 uiam JWKS
  验签侧同一算法轴。家族同版步进（base/rest/iam/testing 齐 0.7.0）。
- **0.6.0**：租户选择转正为 local 引擎能力面——`TenantSelectionStore`（候选枚举 +
  fail-closed 归属校验）、`PendingTokenStore`（一次性 selectionToken，内置
  `MemoryPendingTokenStore`，TTL 5min）与 login 租户门（0/1/n 分流）；`refresh` 纳入
  `IamService` 契约（local 滑动续期 / uiam `grant_type=refresh_token` 轮换）；
  uiam `ensureIdentity` attributes 回传 `uiam_user_id` + `uiam_membership_id`。
  家族同版步进（base/rest/iam/testing 齐 0.6.0）。
- **0.5.1**：facade `IamDeps` 透传 mfa 能力面。
- **0.5.0**：local MFA（TOTP 门 + 一次性 mfaToken 票据）与密码策略 8-64（家族齐步）。
- **0.4.0**：uiam 模式落地（`UiamIamService`——外部认证权威 + JWKS RS256 验签）。
- **0.4.x**：契约演进批次（0.4.4 终审修复：selectTenant 空键不上 wire/标识域对齐/
  verify 权限解析可关；0.4.6 sessionEnricher 登录冻结宿主租户上下文进会话）。
- **0.3.0**：全家族单一导出（rest 五子路径与 iam `/api` `/local` 收口，根入口唯一
  代码口，`/nest` 唯一豁免子路径，`scripts/check-single-export.mjs` 门禁挂入 lint）。
- **0.1.0**：Local IAM 内核首版（契约 + 本地引擎 + guard 骨架）。
