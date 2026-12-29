# unilibs-ts

TypeScript utilities for browsers, Node.js, CLIs and SDKs, plus server-side building
blocks for NestJS services. The 12 packages share a version with unilibs-web.

Part of the [unilibs](https://github.com/zhenbeitech) family: shared
infrastructure libraries with the same discipline across languages
(see also `unilibs-go`, `unilibs-kotlin`).

## Shared packages

| Package | Description |
|---|---|
| [`@zhenbei/unilibs-utils`](packages/utils/) | Framework-independent HTTP contracts, RSQL, transformations, logging and in-memory plugins. Zero runtime dependencies. |
| [`@zhenbei/unilibs-design-tokens`](packages/design-tokens/) | Semantic colors, scales and brand palette composition. |
| [`@zhenbei/unilibs-http`](packages/http/) | Fetch transport, token refresh hooks and SSE. Inject storage outside a browser. |
| [`@zhenbei/unilibs-http-ky`](packages/http-ky/) | HTTP transport adapter for ky v2. |
| [`@zhenbei/unilibs-rest-client`](packages/rest-client/) | List queries, pagination, cursors and problem details. |
| [`@zhenbei/unilibs-dvml-schema`](packages/dvml-schema/) | DVML schemas, built-in material definitions and validation. |
| [`@zhenbei/unilibs-dvml-core`](packages/dvml-core/) | DVML document normalization, patching and editor operations. |
| [`@zhenbei/unilibs-form-schema`](packages/form-schema/) | FSML documents, field definitions and submission validation. |

## Node.js packages

| Package | Description |
|---|---|
| [`@zhenbei/unilibs-base`](packages/base/) | Foundation primitives: BigInt-safe serialization, Snowflake IDs, lenient ISO-8601 time parsing, uuid, plain-object guards. Zero dependencies. |
| [`@zhenbei/unilibs-rest`](packages/rest/) | Carrier of the unilibs REST API standard: pagination/cursor envelopes, RSQL query protocol, unified error body, snake_case serialization pipes, OpenAPI snake-case transform, outbound fetch client. |
| [`@zhenbei/unilibs-testing`](packages/testing/) | Contract assertion helpers and cross-language golden fixtures (envelope/error-body shapes) that guard against implementation drift. |
| [`@zhenbei/unilibs-iam`](packages/iam/) | IAM authentication kit: frozen contracts (error system, types, permission registry, tier guard), a local engine (bcrypt credentials, opaque/JWT dual tokens, login throttling, MFA/tenant gates), a NestJS guard skeleton, and a uIAM adapter client. |

All packages share a single version and step together (enforced by
`scripts/check-single-export.mjs`).

## Migration to 0.9

The eight shared packages above moved from unilibs-web with their npm names
unchanged. All ship compiled ESM and TypeScript declarations. Import the
package root. The Taro adapter, UI kits and renderers remain in unilibs-web. Read the
[entry point changes](packages/utils/README.md) before updating imports.
The web workspace installs matching versions from npm. To test unpublished
changes, run `pnpm build` and `pnpm pack:local` here and use temporary
`file:` overrides in the web workspace.

## Distribution

Install the packages you need from the public npm registry. For example,
a NestJS service can install the REST helpers with `pnpm add @zhenbei/unilibs-rest`.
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
Push the matching tag to both repositories. The Web job waits up to ten
minutes for the TypeScript dependencies on npm.

Configure each package's npm trusted publisher for
`zhenbeitech/unilibs-ts`, workflow `publish-npm.yml`, environment `npm`,
with direct publishing allowed. Restrict the GitHub environment to release
tags. The publish job uses GitHub OIDC and needs no npm token.
If a release stops partway through, rerun the failed job. It checks the
integrity of existing versions before skipping them.

## License

[Apache-2.0](LICENSE)
