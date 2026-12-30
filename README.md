# unilibs-ts

TypeScript utilities for browsers, Node.js, CLIs and SDKs, plus server-side building
blocks for NestJS services. The 12 packages share a version with unilibs-web.

Part of the [unilibs](https://github.com/zhenbeitech) family: shared
infrastructure libraries with the same discipline across languages
(see also `unilibs-go`, `unilibs-kotlin`).

## Packages

All names use the npm prefix `@zhenbei/unilibs-`. All twelve packages and the Web family use the same release version.

| Package | Responsibility |
|---|---|
| [base](packages/base/) | Portable IDs, time and data conversion, error types, logging, storage and plugin primitives |
| [http](packages/http/) | HTTP contracts, ApiError, Fetch transport, token management and SSE |
| [http-ky](packages/http-ky/) | Optional ky transport implementing the same adapter contract |
| [rest](packages/rest/) | Page and cursor envelopes, Problem types and RSQL parser without framework dependencies |
| [rest-client](packages/rest-client/) | RSQL construction, list queries, pagination helpers and Problem response parsing |
| [rest-nest](packages/rest-nest/) | NestJS controllers' DTOs, exception filter, serialization, Prisma adapters and outbound client |
| [testing](packages/testing/) | REST assertions and golden JSON fixtures |
| [iam](packages/iam/) | Identity contracts and local authentication with optional remote SDK and NestJS integration |
| [design-tokens](packages/design-tokens/) | Semantic colors, scales and brand palette composition |
| [dvml-schema](packages/dvml-schema/) | DVML schemas, built-in materials and validation |
| [dvml-core](packages/dvml-core/) | DVML normalization, patching and editor operations |
| [form-schema](packages/form-schema/) | FSML documents, field definitions and submission validation |

## Breaking changes in 0.10

- Replace `utils` imports with `base` for portable helpers, `http` for HTTP contracts and ApiError, and `rest-client` for RSQL builders. Applications own role-specific predicates and labels.
- Import LocalTokenStorage from `web-utils`, and ProTable mappings and tableData from `antd-patterns`.
- Import framework APIs from `rest-nest`. Import Pages, CursorPages, CountResult, parseRsql and protocol types from `rest`. Catch RestInputError outside NestJS. The NestJS exception filter maps this error to 400.
- Read `pagination.page` in offset responses. Errors use `application/problem+json` with a numeric HTTP status and a separate string code. Migrate numeric application subcodes to named codes before upgrading. Legacy numeric inputs fall back to the HTTP category.
- Remote IAM requires the optional official SDK. See [IAM](packages/iam/README.md) for installation and credential handling. Local-only deployments require no remote SDK.

## Distribution

Install the packages you need from the public npm registry. For example,
a NestJS service can install the REST helpers with `pnpm add @zhenbei/unilibs-rest-nest @zhenbei/unilibs-rest`.
For a browser or service REST client, see [@zhenbei/unilibs-rest-client](packages/rest-client/).

When migrating from the earlier workspace names, replace `@zhenbei/unilibs-ts-<name>`
with `@zhenbei/unilibs-<name>` in dependencies and imports. The `/nest` and
`/fixtures/*` subpaths are unchanged.

Maintainers can publish the 12 packages with `pnpm publish:npm`.
For Git-based distribution, `node scripts/publish-dist.mjs` prepares
`dist/<pkg>` branches and `<pkg>-v<version>` tags with sibling dependencies
pinned to their matching tags.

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

Set `FSML_JVM_ROOT` to the unilibs-dsl-kotlin checkout to include the three optional cross-language parity tests.

## npm releases

Branch pushes run the build, lint, type checks, tests and archive checks.
Only a pushed stable version tag such as `v1.2.3` can publish. The tagged
commit must be on `main` and the version must match every public package.
Publish the TypeScript tag first. Verify all pinned versions before pushing the matching Web tag. The Web job waits up to ten
minutes for the TypeScript dependencies on npm.

Configure each package's npm trusted publisher for
`zhenbeitech/unilibs-ts`, workflow `publish-npm.yml`, environment `npm`,
with direct publishing allowed. Restrict the GitHub environment to release
tags. The publish job uses GitHub OIDC and needs no npm token.
If a release stops partway through, rerun the failed job. It checks the
integrity of existing versions before skipping them.

## License

[Apache-2.0](LICENSE)
