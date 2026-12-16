# MuxLedger

MuxLedger is Stellar-native virtual-account reconciliation infrastructure. It is
being designed to let businesses issue virtual payment destinations using
Stellar CAP-84 muxed contract addresses (`W...`), associate those destinations
with customers or invoices, and reconcile incoming payments from verified
Soroban RPC events.

> **Current status:** the engineering foundation is complete and verified on
> GitHub CI. The initial product slice is now being implemented: single-tenant
> bearer-authenticated CAP-84 destination issuance, customer/invoice
> attribution, verified idempotent testnet RPC ingestion, and exact
> reconciliation queries. Custody/signing, mainnet, multi-tenancy, webhooks,
> and operator dashboard workflows remain out of scope. See
> [Scope](docs/product/scope.md), [Non-goals](docs/product/non-goals.md), and
> the [initial product slice plan](docs/plans/initial-product-slice-plan.md).

## Quick start

Prerequisites: Node.js 26 LTS (`.nvmrc` pins the CI patch), pnpm 12.18.0, and
Rust 1.99.1. Stellar CLI 30.1.0 is additionally required for contract WASM
builds. Full instructions are in [Local setup](docs/development/local-setup.md).

```bash
pnpm install --frozen-lockfile
cp .env.example apps/api/.env
pnpm db:migrate
```

Run the pieces in separate terminals:

```bash
pnpm dev:api      # Fastify API on http://127.0.0.1:3001
pnpm dev:web      # Next.js dashboard shell on http://localhost:3000
pnpm dev:worker   # Worker process (lifecycle scaffold only)
```

Verify everything:

```bash
pnpm verify           # format, lint, typecheck, tests, builds, AI context
pnpm contracts:check  # Rust fmt, clippy, tests, Stellar CLI WASM build
pnpm verify:all       # both (requires Stellar CLI on PATH)
```

## Repository map

| Path               | Responsibility                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------- |
| `apps/api`         | Fastify HTTP server, separate worker entry, SQLite/Drizzle persistence, explicit migrations |
| `apps/web`         | Next.js App Router foundation-status dashboard and API health probe                         |
| `packages/domain`  | Pure TypeScript safety primitives (`uint64` identifiers)                                    |
| `packages/stellar` | Official Stellar SDK boundary, CAP-84 aware address parsing                                 |
| `contracts`        | Standalone Rust/Soroban workspace with a minimal toolchain shell                            |
| `docs`             | Product, architecture, ADRs, development guides, and plans                                  |
| `.claude`          | Claude Code rules, read-only reviewers, one project skill, plugin/MCP settings              |

## Common commands

| Goal                                | Command                                                                       |
| ----------------------------------- | ----------------------------------------------------------------------------- |
| Install                             | `pnpm install --frozen-lockfile`                                              |
| Validate local API env              | `pnpm env:check`                                                              |
| Generate / apply migrations         | `pnpm db:generate` / `pnpm db:migrate`                                        |
| Run all JS tests                    | `pnpm test`                                                                   |
| Format / check formatting           | `pnpm format` / `pnpm format:check`                                           |
| Lint / typecheck                    | `pnpm lint` / `pnpm typecheck`                                                |
| Build API and web                   | `pnpm build`                                                                  |
| Validate Claude context             | `pnpm check:context`                                                          |
| Full JS verification                | `pnpm verify`                                                                 |
| Contract fmt/clippy/test/WASM build | `pnpm contracts:fmt`, `contracts:clippy`, `contracts:test`, `contracts:build` |
| Full contract verification          | `pnpm contracts:check`                                                        |
| Full repository verification        | `pnpm verify:all`                                                             |

## API surface (foundation only)

| Endpoint      | Behavior                                                                                 |
| ------------- | ---------------------------------------------------------------------------------------- |
| `GET /health` | Liveness: `200 {"status":"ok","service":"muxledger-api"}`                                |
| `GET /ready`  | Readiness: `SELECT 1` against SQLite; `200 ready` or `503 not_ready` with a generic body |

There are no product routes. Unknown routes and errors use a consistent envelope:
`{ "error": { "code": "...", "message": "...", "requestId": "..." } }`.

## Architecture and decisions

- [Architecture overview](docs/architecture/overview.md)
- [Component responsibilities](docs/architecture/components.md)
- [Data flows](docs/architecture/data-flows.md)
- [Architecture Decision Records](docs/decisions/README.md)
- [Foundation implementation plan](docs/plans/foundation-implementation-plan.md)

Key verified versions and decisions: Node.js 26 LTS, pnpm 12.18.0, TypeScript
6.0.3 (TypeScript 7 is outside `typescript-eslint`'s current peer range),
Next.js 16.5.2, React 19.3.1, Fastify 5.12.10, Drizzle ORM 0.45.4 with
`better-sqlite3` 13.2.0, `@stellar/stellar-sdk` 17.5.0, Rust 1.99.1,
`soroban-sdk` 30.0.0, and Stellar CLI 30.1.0.

## Documentation

Product and architecture:

- [Product overview](docs/product/overview.md)
- [Initial scope](docs/product/scope.md)
- [Domain glossary](docs/product/glossary.md)
- [Non-goals](docs/product/non-goals.md)
- [Foundation implementation plan](docs/plans/foundation-implementation-plan.md)

Development:

- [Local setup](docs/development/local-setup.md)
- [Environment variables](docs/development/environment.md)
- [Testing](docs/development/testing.md)
- [Debugging](docs/development/debugging.md)
- [Security policy](SECURITY.md)

AI-native engineering context:

- [CLAUDE.md](CLAUDE.md) — lean entry point and context routing
- `.claude/rules/` — path-scoped financial, API/worker, database, Stellar/contract, and frontend rules
- `.claude/agents/` — read-only Stellar protocol and security-invariant reviewers
- `.claude/skills/database-migration/` — project-specific Drizzle migration workflow
- `.claude/settings.json` — Claude Code plugin enablement and secret-read protections
- `.mcp.json` — official read-only Stellar Developer Docs MCP (`https://developers.stellar.org/mcp`)

Project-enabled Claude plugins (Superpowers, Security Guidance, Context7,
TypeScript/Rust LSPs, and the official Stellar Dev plugin) must be installed
once per user; see [Local setup](docs/development/local-setup.md) and the
[AI-native context ADR](docs/decisions/0006-ai-native-context-architecture.md).

## Security

Non-negotiable invariants include exact integer accounting (no floating-point
money), canonical string handling for `uint64` identifiers (never JS `number`),
verification of chain data, at-least-once-safe ingestion design, no exposed
secrets, and a strict distinction between off-chain attributed balances and
pooled on-chain asset balances. Read [SECURITY.md](SECURITY.md) before handling
credentials or adding payment/chain functionality.

## License

Proprietary and unlicensed at this stage. All rights reserved.
