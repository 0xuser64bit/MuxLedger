# Architecture Overview

## Goals

MuxLedger is a modular monolith on the server with an authenticated Next.js
operator console in front. Boundaries exist where responsibilities or trust
levels differ:

- browser/client UI versus server-rendered operator code and secrets;
- Fastify operator API and worker versus browser bundles;
- pure domain math/identifier rules versus I/O and frameworks;
- Stellar protocol/SDK integration versus application logic;
- Rust/WASM contracts versus TypeScript services;
- HTTP requests versus background RPC ingestion.

## System context

```text
             ┌───────────────────────────────────────────────┐
             │ Browser (operator)                             │
             │  HttpOnly HMAC session cookie only             │
             └───────────────────┬───────────────────────────┘
                                 │ HTTPS (same-origin UI)
                                 ▼
      ┌──────────────────────────────────────────────────────────┐
      │ apps/web (Next.js App Router on Vercel)                   │
      │  /login → operator password → session cookie              │
      │  server components & actions ──► typed server API client  │
      │  display-only exact asset formatting (no floats)          │
      └──────────────────────────┬───────────────────────────────┘
                                 │ HTTPS + Authorization: Bearer (server-only)
                                 ▼
┌──────────────────────────────────────────────────────────────────┐
│ Caddy (Oracle VM TLS) ─► 127.0.0.1:4410 ─► Docker Compose          │
│                                                                  │
│  Fastify API ──► /health, /ready (public)                         │
│                 └► /v1/* (bearer auth, 64 KiB body cap)           │
│                      customers, invoices, destinations,           │
│                      reconciliation reads, payments filters,      │
│                      operator status/telemetry                    │
│                              │                                    │
│                              ▼                                    │
│                 application modules ──► packages/domain           │
│                              │           (exact i128/uint64)     │
│                              ▼                                    │
│  Worker ──► IngestionService ──► packages/stellar                 │
│  poll loop       │                 (official SDK RPC/events)      │
│                  ▼                        │                      │
│  SQLite volume (Drizzle) ◄────────────────┘                      │
│  customers, invoices, destinations, chain_payments,              │
│  ingestion_cursors (+ telemetry)                                 │
└──────────────────────────────────────────────────┬───────────────┘
                                                   ▼
                              Stellar testnet RPC (getHealth /
                              getEvents / getTransaction)
```

`contracts/` remains an independent Rust workspace with a constructor-only
shell used to verify the Soroban 30 toolchain. The product uses the existing
SAC and a pooled contract; no custom contract methods participate in payments.

## Repository boundaries

| Location           | Language           | Owns                                                                                                                                                                           | Must not own                                                                     |
| ------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| `apps/api`         | TypeScript         | Fastify transport, bearer auth, validated config, logging/errors/security headers, product services, worker ingestion, status telemetry, SQLite/Drizzle/migrations, backup CLI | Contract logic, custody/signing, arbitrary SDK parsing, browser session secrets  |
| `apps/web`         | TypeScript / React | Server-rendered operator console, login/session cookie, login throttling, server-only API client, exact display formatting, accessible/responsive UI                           | SQLite access, Stellar SDK/signing, exposing API token/secrets to client bundles |
| `packages/domain`  | TypeScript         | Exact `uint64`/`i128` parsing, aggregate/invoice balance math, no I/O                                                                                                          | Frameworks, DB, network, environment                                             |
| `packages/stellar` | TypeScript         | Only backend import home for `@stellar/stellar-sdk`: address validation/formatting, SAC event decoding, RPC client boundary, test-only fixture subpath                         | Persistence, reconciliation policy, environment loading                          |
| `contracts`        | Rust / WASM        | Toolchain shell and future on-chain code after a reviewed design                                                                                                               | Off-chain ledgers, customer data, secrets                                        |
| `docs`             | Markdown           | Product constraints, architecture, ADRs, development/deployment guides, plans                                                                                                  | Runtime code                                                                     |
| `.claude`          | Markdown / JSON    | Project-specific AI context, rules, reviewers, migration skill                                                                                                                 | Duplicated upstream skills                                                       |

Dependency direction:

```text
Browser ──HTTPS──► apps/web ──HTTP(S)+Bearer──► apps/api ──► packages/stellar ──► packages/domain
                                                  │                                  ▲
                                                  └──────────────────────────────────┘
apps/web never imports apps/api source, SQLite/Drizzle, or @stellar/stellar-sdk.
packages/domain has no runtime dependencies.
packages/stellar depends on @stellar/stellar-sdk and packages/domain.
```

The worker uses domain/persistence/Stellar boundary code and never imports
Fastify route modules. Domain code imports no frameworks, SDKs, or I/O. Only
`packages/stellar` imports `@stellar/stellar-sdk` in backend runtime code.

## Accepted architecture decisions

| Concern                    | Decision                                                                                                    | Record                                                                           |
| -------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Workspace/service shape    | Modular monolith, pnpm workspace                                                                            | [ADR 0001](../decisions/0001-modular-monolith-and-workspace.md)                  |
| Runtime/toolchain          | Node 26 LTS, TypeScript 6.0.3, source-only internal packages bundled by API                                 | [ADR 0002](../decisions/0002-typescript-runtime-and-toolchain.md)                |
| Persistence                | SQLite, Drizzle ORM, explicit migrations, canonical TEXT identifiers/amounts                                | [ADR 0003](../decisions/0003-sqlite-drizzle-persistence.md)                      |
| Stellar boundary           | SDK 17.5.0 adapter, CAP-84 address handling, testnet-first                                                  | [ADR 0004](../decisions/0004-stellar-integration-and-cap84.md)                   |
| Contracts                  | Rust 1.99.1 / Soroban SDK 30 / Stellar CLI 30.1.0, constructor-only shell                                   | [ADR 0005](../decisions/0005-soroban-contract-workspace.md)                      |
| AI-native context          | Progressive disclosure through Claude Code                                                                  | [ADR 0006](../decisions/0006-ai-native-context-architecture.md)                  |
| Auth/network/custody       | Single-tenant bearer token, testnet one-contract/one-asset, no custody                                      | [ADR 0007](../decisions/0007-single-tenant-auth-network-and-custody-boundary.md) |
| Issuance/attribution       | Random immutable destinations, exact i128 base units, FK constraints                                        | [ADR 0008](../decisions/0008-cap84-destination-issuance-and-attribution.md)      |
| Ingestion/reconciliation   | Verify RPC events + tx, confirmation lag, DB event-id idempotency, fail-closed gaps, derived invoice status | [ADR 0009](../decisions/0009-verified-rpc-ingestion-and-reconciliation.md)       |
| Operator console/telemetry | Server-side Next.js BFF, HMAC HttpOnly sessions, read-only status/cursor telemetry, exact display metadata  | [ADR 0010](../decisions/0010-operator-console-and-ingestion-telemetry.md)        |

## Non-negotiable invariants

1. Financial amounts never use floating-point arithmetic; per-payment/invoice
   amounts are exact `i128` base units as canonical decimal strings, aggregates
   use `bigint` (or exact string math on the web), and display conversion is
   string-based presentation only.
2. Arbitrary `uint64` identifiers remain canonical decimal strings; never JS
   `number`.
3. Incoming RPC events/transactions are untrusted until configured contract,
   event shape, transaction success, and ledger consistency checks pass.
4. Ingestion supports at-least-once delivery: DB-unique RPC event ID, atomic
   payment insertion, cursor advanced only after complete verified range scans.
5. Cursor retention gaps and malformed matching events fail closed; ledgers are
   never silently skipped.
6. API token/secrets never appear in sources, logs, errors, browser bundles,
   HTML, cookies, or Git. The browser receives only an HMAC-signed session
   cookie; single-tenant auth does not authorize any on-chain action.
7. No private keys, signing, transaction submission, fee sponsorship, or
   custody exist in backend code. A demo payer identity may exist only outside
   the repository for testnet verification.
8. Off-chain attributed totals are never presented as the pooled on-chain asset
   balance, and a `W...` destination creates no separate on-chain balance.
9. Muxed addresses are not used as contract storage keys; the configured pooled
   contract ID is used for storage/identity.

## Implemented state

- Foundation: workspace/tooling, API/worker lifecycle, SQLite/Drizzle, CI, AI
  context, Soroban toolchain shell.
- Product slice: bearer auth, testnet/contract/asset config, customers,
  invoices, immutable CAP-84 destinations, verified idempotent RPC ingestion in
  the worker, derived reconciliation queries, and payment listing/filtering.
- Production increment: authenticated responsive operator console (`apps/web`),
  paginated `/v1/operator/*` read views with server-side search/filters/joined labels/exact totals,
  additive read-model ordering indexes (migration `0004`), no-prefetch client navigation with
  pending link announcements and deep-link-preserving auth proxy,
  server-side session login/throttling, operator status/telemetry reads, list
  and filter endpoints, hardened headers/body cap, SQLite online backups,
  Docker/Caddy/Vercel deployment.
- Not implemented: webhook delivery, multi-user accounts/RBAC, custom contract
  logic, mainnet/multi-asset support, archival gap backfill, destination
  retirement/manual adjustments, accounting general-ledger features, scheduled
  backup automation.
