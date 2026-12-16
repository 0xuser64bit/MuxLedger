# Architecture Overview

## Goals

MuxLedger starts as a modular monolith because the initial slice operates on
Stellar testnet with one configured pooled contract and one SAC asset. Boundaries
exist where responsibilities or trust levels actually differ:

- server-side operator API and dashboard versus browser/client code;
- pure domain math/identifier rules versus I/O and frameworks;
- Stellar protocol/SDK integration versus application logic;
- Rust/WASM contracts versus TypeScript services;
- HTTP requests versus background RPC ingestion.

## System context

```text
                   ┌────────────────────────────────┐
                   │     apps/web (Next.js)         │
                   │ foundation-status shell only   │
                   └───────────────┬────────────────┘
                                   │ GET /health (unauthenticated)
                                   ▼
┌────────────────────────────────────────────────────────────────────┐
│                        apps/api (Node.js)                           │
│                                                                    │
│  Fastify HTTP entry ──► /health, /ready (public)                   │
│                       └► /v1/* bearer-authenticated product API    │
│                            customers, invoices, destinations,      │
│                            reconciliation reads                    │
│                              │                                     │
│                              ▼                                     │
│                    application modules ──► packages/domain         │
│                              │              (exact i128/uint64)   │
│                              ▼                                     │
│  Worker entry ──► IngestionService ──► packages/stellar            │
│    poll loop           │                  (official SDK RPC/events)│
│                        ▼                         │                 │
│  SQLite (Drizzle) ◄────┴── payments/cursors      │ read-only       │
│  customers, invoices, destinations, chain_payments, ingestion_cursors
└──────────────────────────────────────────────────┼─────────────────┘
                                                   ▼
                                 Stellar testnet RPC
                         getHealth / getEvents / getTransaction
```

`contracts/` remains an independent Rust workspace with a constructor-only
shell used to verify the Soroban 30 toolchain. The initial slice does not need
custom contract logic: payers send the supported asset through the existing SAC
to a `W...` destination, and MuxLedger ingests/verifies the resulting SAC events
off-chain.

## Repository boundaries

| Location           | Language           | Owns                                                                                                                                                   | Must not own                                                             |
| ------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `apps/api`         | TypeScript         | Fastify transport, bearer auth, validated config, logging, errors, product services, worker ingestion, SQLite/Drizzle/migrations                       | Contract logic, custody/signing, arbitrary SDK parsing                   |
| `apps/web`         | TypeScript / React | Server-rendered foundation status shell and reachability check                                                                                         | SQLite access, signing keys, product dashboard workflows (not built yet) |
| `packages/domain`  | TypeScript         | Exact `uint64`/`i128` parsing, aggregate/invoice balance math, no I/O                                                                                  | Frameworks, DB, network, environment                                     |
| `packages/stellar` | TypeScript         | Only backend import home for `@stellar/stellar-sdk`: address validation/formatting, SAC event decoding, RPC client boundary, test-only fixture subpath | Persistence, reconciliation policy, environment loading                  |
| `contracts`        | Rust / WASM        | Toolchain shell and future on-chain code after a reviewed design                                                                                       | Off-chain ledgers, customer data, secrets                                |
| `docs`             | Markdown           | Product constraints, architecture, ADRs, development guides, plans                                                                                     | Runtime code                                                             |
| `.claude`          | Markdown / JSON    | Project-specific AI context, rules, reviewers, migration skill                                                                                         | Duplicated upstream skills                                               |

Dependency direction:

```text
apps/api ──► packages/stellar ──► packages/domain
    │                              ▲
    └──────────────────────────────┘
apps/web ──► unauthenticated API /health only (no DB or Stellar SDK)
packages/domain has no runtime dependencies.
packages/stellar depends on @stellar/stellar-sdk and packages/domain.
```

The worker uses domain/persistence/Stellar boundary code and never imports
Fastify routes. Domain code imports no frameworks, SDKs, or I/O. Only
`packages/stellar` imports `@stellar/stellar-sdk` in backend runtime code.

## Accepted architecture decisions

| Concern                  | Decision                                                                                                    | Record                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Workspace/service shape  | Modular monolith, pnpm workspace                                                                            | [ADR 0001](../decisions/0001-modular-monolith-and-workspace.md)                  |
| Runtime/toolchain        | Node 26 LTS, TypeScript 6.0.3, source-only internal packages bundled by API                                 | [ADR 0002](../decisions/0002-typescript-runtime-and-toolchain.md)                |
| Persistence              | SQLite, Drizzle ORM, explicit migrations, canonical TEXT identifiers/amounts                                | [ADR 0003](../decisions/0003-sqlite-drizzle-persistence.md)                      |
| Stellar boundary         | SDK 17.5.0 adapter, CAP-84 address handling, testnet-first                                                  | [ADR 0004](../decisions/0004-stellar-integration-and-cap84.md)                   |
| Contracts                | Rust 1.99.1 / Soroban SDK 30 / Stellar CLI 30.1.0, constructor-only shell                                   | [ADR 0005](../decisions/0005-soroban-contract-workspace.md)                      |
| AI-native context        | Progressive disclosure through Claude Code                                                                  | [ADR 0006](../decisions/0006-ai-native-context-architecture.md)                  |
| Auth/network/custody     | Single-tenant bearer token, testnet one-contract/one-asset, no custody                                      | [ADR 0007](../decisions/0007-single-tenant-auth-network-and-custody-boundary.md) |
| Issuance/attribution     | Random immutable destinations, exact i128 base units, FK constraints                                        | [ADR 0008](../decisions/0008-cap84-destination-issuance-and-attribution.md)      |
| Ingestion/reconciliation | Verify RPC events + tx, confirmation lag, DB event-id idempotency, fail-closed gaps, derived invoice status | [ADR 0009](../decisions/0009-verified-rpc-ingestion-and-reconciliation.md)       |

## Non-negotiable invariants

1. Financial amounts never use floating-point arithmetic; per-payment/invoice
   amounts are exact `i128` base units as canonical decimal strings, aggregates
   use `bigint`.
2. Arbitrary `uint64` identifiers remain canonical decimal strings; never JS
   `number`.
3. Incoming RPC events/transactions are untrusted until configured contract,
   event shape, transaction success, and ledger consistency checks pass.
4. Ingestion supports at-least-once delivery: DB-unique RPC event ID, atomic
   payment insertion, cursor advanced only after complete verified range scans.
5. Cursor retention gaps and malformed matching events fail closed; ledgers are
   never silently skipped.
6. API token/secrets never appear in source, logs, errors, client bundles, or
   Git. Single-tenant auth does not authorize any on-chain action.
7. No private keys, signing, transaction submission, fee sponsorship, or
   custody exist in MuxLedger.
8. Off-chain attributed totals are never presented as the pooled on-chain asset
   balance, and a `W...` destination creates no separate on-chain balance.
9. Muxed addresses are not used as contract storage keys; the configured pooled
   contract ID is used for storage/identity.

## Implemented state

- Foundation: workspace/tooling, API/worker lifecycle, SQLite/Drizzle, CI, AI
  context, Soroban toolchain shell.
- Initial product slice: bearer auth, testnet/contract/asset config, customers,
  invoices, immutable CAP-84 destinations, verified idempotent RPC ingestion in
  the worker, derived reconciliation queries, and payment listing.
- Not implemented: webhook delivery, multi-tenant auth/roles, custom contract
  logic, mainnet/multi-asset support, operator dashboard workflows, archival
  gap backfill, destination retirement/manual adjustments, and accounting
  general-ledger features.
