# ADR 0002: TypeScript Runtime, Toolchain, and Build Strategy

- Status: Accepted
- Date: 2026-12-16
- Verified versions: Node.js 26.15.0 (CI), pnpm 12.18.0, TypeScript 6.0.3,
  ESLint 10.17.0, Prettier 3.10.3, Vitest 5.1.2, tsx 4.23.16, tsup 9.0.0

## Context

The engineering foundation must be reproducible, strict, fast to run locally,
and supported by the current lint/test ecosystem. Node.js 26 is the active LTS
line in December 2026. TypeScript 7.0.2 is the latest npm release, but
`typescript-eslint` 8.76.0 declares a peer range of `>=4.8.4 <6.1.0`. The Stellar
JS SDK 17.5.0, Vitest 5.1.2, and tsup 9.0.0 all support Node 26.

The backend needs a production build with multiple entry points (HTTP server,
worker, migration CLI) and workspace packages that do not require their own
publish/bundle pipeline.

## Decision

- **Runtime:** Node.js 26 LTS. `engines.node` is `>=26.0.0 <27`; `.nvmrc` and CI
  pin 26.15.0 for reproducibility. Local 26.12.1 satisfies the engine range.
- **Package manager:** pnpm 12.18.0 pinned with `packageManager`; one root
  `pnpm-lock.yaml`; exact dependency versions in manifests; frozen lockfile in
  CI. Dependency updates are deliberate PRs, not automatic floating ranges.
- **TypeScript:** 6.0.3 everywhere. Revisit TypeScript 7 only after
  `typescript-eslint` declares support. `tsconfig.base.json` enables `strict`,
  `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noImplicitOverride`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`,
  and related safety flags. Apps may extend it with platform-specific settings
  (`jsx`, DOM libs, Node types).
- **Internal packages are source-only ("just-in-time" packages):**
  `packages/domain` and `packages/stellar` export TypeScript source through
  `exports`. They have no build step or `dist/`. Consumers that execute or bundle
  them — `tsx` (development/tests), `tsup` (API production build), and Next.js
  (if it imports them, via `transpilePackages`) — compile them.
- **API build:** `tsup` bundles `server`, `worker/main`, and `db/migrate` entry
  points to ESM in `dist/` with sourcemaps; npm dependencies remain external.
- **Testing:** Vitest per workspace, invoked through `pnpm -r --if-present test`.
  Tests live beside source as `*.test.ts` (or in `test/` for integration
  helpers) and use Node's built-in assertions or Vitest expectations.
- **Linting/formatting:** ESLint 10 flat config at the root using
  `typescript-eslint` strict + stylistic configs and Prettier. Prettier owns
  formatting; ESLint owns correctness rules.

## Consequences

- Workspace packages cannot be published as standalone compiled npm packages
  without adding a build step; they are private application code, so this is
  acceptable and keeps development simple.
- Type checking is a separate `tsc --noEmit` step per workspace because bundlers
  (`tsup`, Next.js) transpile without type checking.
- TypeScript 6.0.3 lags the latest 7.x release until the lint ecosystem catches
  up. This is preferable to dropping type-aware ecosystem compatibility or
  suppressing peer dependency mismatches.
- Native dependencies (`better-sqlite3`) are allowed to run install scripts
  explicitly through pnpm's build-script allowlist; all other dependency build
  scripts are denied by default.

## Alternatives considered

- **TypeScript 7.0.2 with `typescript-eslint` forced:** rejected; unsupported
  peer combination would produce fragile lint behavior and ignored peer
  warnings.
- **Project references / compiled packages:** rejected for now. They require
  every package edit to rebuild declarations and add orchestration to dev and
  typecheck scripts. Source-only packages are simpler for private code.
- **Node.js 24 LTS:** viable and supported by the selected packages, but Node.js
  26 is the current active LTS line with a longer support runway and is already
  installed in the development environment.
- **Biome or oxlint instead of ESLint + Prettier:** not chosen; the team and
  Claude Code ecosystem have broader established support for ESLint/Prettier and
  the official TypeScript ESLint rules.
