# Architecture Overview

## Goals

The architecture favors a small number of clear boundaries over distribution.
MuxLedger starts as a modular monolith because the initial scope (one contract,
one asset, testnet) does not justify the operational and consistency costs of
microservices. Boundaries are placed where responsibilities or trust levels
actually differ:

- browser/UI code versus server code;
- pure domain rules versus I/O and frameworks;
- Stellar protocol integration versus application logic;
- Rust/WASM contracts versus TypeScript services;
- HTTP request handling versus background processing.

## System context

```text
                  ┌────────────────────────────┐
                  │      apps/web (Next.js)    │
                  │  dashboard shell (future)  │
                  └─────────────┬──────────────┘
                                │ HTTP (health probe today)
                                ▼
┌───────────────────────────────────────────────────────────────┐
│                     apps/api (Node.js)                        │
│                                                               │
│  Fastify HTTP entry ──► routes → application modules → domain │
│                                                               │
│  Worker entry ───────► future ingestion/reconciliation        │
│                                                               │
│  Shared: config, logging, error model, Drizzle repositories   │
└───────────────┬───────────────────────────────┬───────────────┘
                │                               │
                ▼                               ▼
      SQLite (local file, Drizzle)      packages/stellar adapter
      off-chain state, no product        (official Stellar JS SDK)
      tables yet                                  │
                                                  │ future, verified calls
                                                  ▼
                                        Stellar testnet RPC + SAC

contracts/ (independent Rust workspace, Soroban SDK 30)
  minimal contract shell for toolchain verification; no product logic
```

The API and worker are separate **entry points** built from the same backend
application. They share code and a local SQLite database, but run as separate
processes so background work cannot block HTTP traffic and can later be scaled
or isolated independently. SQLite is a single-node, single-writer store in this
phase; deploying multiple API/worker replicas against one SQLite file is not a
supported topology.

## Repository boundaries

| Location           | Language           | Owns                                                                                                           | Must not own                                                                           |
| ------------------ | ------------------ | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `apps/api`         | TypeScript         | HTTP transport, validated configuration, logging, error mapping, worker lifecycle, database access, migrations | UI code, contract logic, ad hoc Stellar protocol parsing                               |
| `apps/web`         | TypeScript / React | Server-rendered dashboard shell, presentation, future operator workflows via API                               | Direct SQLite access, secrets, signing keys, business rules duplicated from API/domain |
| `packages/domain`  | TypeScript         | Pure domain primitives and invariants with no framework or I/O dependencies                                    | Network calls, database access, logging, environment variables                         |
| `packages/stellar` | TypeScript         | Integration with the official Stellar SDK, network/address primitives                                          | Product workflows, persistence, business attribution                                   |
| `contracts`        | Rust / WASM        | On-chain contract code and tests when responsibilities are designed                                            | Off-chain ledgers, customer data, secrets                                              |
| `docs`             | Markdown           | Product constraints, architecture, decisions, development guides, plans                                        | Runtime code                                                                           |
| `.claude`          | Markdown / JSON    | Project-specific AI context and guardrails                                                                     | Duplicated upstream skill implementations                                              |

Dependency direction inside the TypeScript workspace:

```text
apps/api ──► packages/stellar ──► packages/domain
    │                              ▲
    └──────────────────────────────┘
apps/web ──► (future shared client/domain packages only if justified)

packages/domain has no runtime dependencies.
packages/stellar depends only on @stellar/stellar-sdk and packages/domain.
```

The web app does not import database modules or Stellar server adapters. The
worker does not expose HTTP routes. Domain code does not import Fastify,
Drizzle, Pino, Zod, or the Stellar SDK.

## Technology baseline

| Concern                         | Decision                                                           | Record                                                            |
| ------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------- |
| Workspace and service shape     | Modular monolith, pnpm workspace                                   | [ADR 0001](../decisions/0001-modular-monolith-and-workspace.md)   |
| TypeScript runtime/build        | Node.js 26 LTS, TypeScript 6.0.x, source-only internal packages    | [ADR 0002](../decisions/0002-typescript-runtime-and-toolchain.md) |
| Persistence                     | SQLite, Drizzle ORM, `better-sqlite3`, explicit migrations         | [ADR 0003](../decisions/0003-sqlite-drizzle-persistence.md)       |
| Stellar application integration | `@stellar/stellar-sdk` 17.5.0, CAP-84 aware adapter, testnet-first | [ADR 0004](../decisions/0004-stellar-integration-and-cap84.md)    |
| Smart contracts                 | Rust 1.99.1, Soroban SDK 30.0.0, Stellar CLI 30.1.0                | [ADR 0005](../decisions/0005-soroban-contract-workspace.md)       |
| AI-native context               | Progressive disclosure through Claude Code                         | [ADR 0006](../decisions/0006-ai-native-context-architecture.md)   |

## Non-negotiable invariants

These apply to every future module and contract:

1. Financial amounts never use floating-point arithmetic.
2. Arbitrary `uint64` identifiers never become JavaScript `number` values.
3. Incoming transaction/event data is untrusted until verified against the
   configured network, contract, asset, and protocol rules.
4. Event processing is designed for at-least-once delivery with idempotent
   persistence.
5. Private keys, secrets, and credentials never appear in source, logs, client
   bundles, or Git history.
6. An off-chain ledger balance is never conflated with the pooled on-chain asset
   balance.
7. A CAP-84 `W...` address is an addressing/attribution value. It does not create
   a separate on-chain balance and cannot be used as a contract storage key.
8. Financial writes and idempotency records must be committed atomically where
   a partial application would corrupt reconciliation state.

## Current implementation state

The foundation implements only:

- repository/tooling scaffolding and CI;
- health/readiness infrastructure, validated configuration, logging, error
  handling, and explicit SQLite migration infrastructure (no product tables);
- a separate worker lifecycle with no ingestion work;
- safe identifier primitives and a tested CAP-84 address adapter;
- a dashboard shell and a minimal Soroban contract toolchain shell.

Product modules, tables, routes, and contract interfaces are intentionally
absent. See [Data flows](data-flows.md) for both current and planned flows.
