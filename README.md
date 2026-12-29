# unilibs-ts

Server-side TypeScript foundation for NestJS services — technical infrastructure
only, business-agnostic. Every package in this repo is a building block for
service backends: wire protocols, serialization discipline, authentication
primitives, and contract tests. No business-domain code ships here.

Part of the [unilibs](https://github.com/zhenbeitech) family: shared
infrastructure libraries with the same discipline across languages
(see also `unilibs-go`, `unilibs-kotlin`).

## Packages

| Package | Description |
|---|---|
| [`@zhenbei/unilibs-ts-base`](packages/base/) | Foundation primitives: BigInt-safe serialization, Snowflake IDs, lenient ISO-8601 time parsing, uuid, plain-object guards. Zero dependencies. |
| [`@zhenbei/unilibs-ts-rest`](packages/rest/) | Carrier of the unilibs REST API standard: pagination/cursor envelopes, RSQL query protocol, unified error body, snake_case serialization pipes, OpenAPI snake-case transform, outbound fetch client. |
| [`@zhenbei/unilibs-ts-testing`](packages/testing/) | Contract assertion helpers and cross-language golden fixtures (envelope/error-body shapes) that guard against implementation drift. |
| [`@zhenbei/unilibs-ts-iam`](packages/iam/) | IAM authentication kit: frozen contracts (error system, types, permission registry, tier guard), a local engine (bcrypt credentials, opaque/JWT dual tokens, login throttling, MFA/tenant gates), a NestJS guard skeleton, and a uIAM adapter client. |

All packages share a single version and step together (enforced by
`scripts/check-single-export.mjs`).

## Distribution

Two modes are supported:

- **Git tags** (recommended): `node scripts/publish-dist.mjs` builds each
  package, rewrites cross-package `workspace:*` deps to sibling git-tag
  references, and publishes tarball contents to `dist/<pkg>` branches tagged
  `<pkg>-v<version>`. Consumers install directly from the git remote:
  `pnpm add git+ssh://<remote>#rest-v0.1.0`.
- **npm packages**: `pnpm publish:npm` builds and publishes all packages to a
  registry. (Publishing to a public registry is upcoming work; `publishConfig`
  is intentionally not configured yet.)

Local development against consumers can use `pnpm pack:local`, which packs
each package to `dist-local/<pkg>.tgz` for `file:` installation.

## Contract fixtures

`packages/testing/fixtures/*.golden.json` files are **contracts**, not test
data: they pin the wire shape of envelopes and error bodies shared across
language implementations. When changing a wire shape, change the fixtures
**first**, then the implementations and tests.

## Quick start

Requirements: Node >= 22, pnpm.

```bash
pnpm install
pnpm build      # tsc build for all packages
pnpm test       # vitest run
pnpm typecheck  # tsc --noEmit for all packages
pnpm lint       # oxlint + single-export guard
pnpm format     # oxfmt
```

## License

[Apache-2.0](LICENSE)
