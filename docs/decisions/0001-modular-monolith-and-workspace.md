# ADR 0001: Modular Monolith and pnpm Workspace Boundaries

- Status: Accepted
- Date: 2026-12-16

## Context

MuxLedger is starting with one contract, one asset, Stellar testnet, and a small
founding team. It needs strong separation between UI, HTTP/background
processing, pure domain rules, Stellar protocol integration, and on-chain Rust
code without taking on distributed-systems operations. Future payment ingestion
requires transactional idempotency, which is simpler to guarantee close to a
single database.

## Decision

Use a **modular monolith** in one repository with pnpm workspaces:

- `apps/api` — Fastify HTTP server and a separate worker entry point in the same
  backend package, sharing SQLite/Drizzle persistence.
- `apps/web` — Next.js dashboard.
- `packages/domain` — pure TypeScript invariants with no I/O or framework
  dependencies.
- `packages/stellar` — the only backend home for direct Stellar SDK imports.
- `contracts` — an independent Rust Cargo workspace.

Create only packages with a real independent responsibility. Database and
environment modules stay inside `apps/api` until a second consumer exists.
There is no monorepo task orchestrator: root pnpm scripts call workspace scripts
directly. The web app never accesses SQLite or Stellar RPC directly.

## Consequences

- One API deployment artifact contains both HTTP and worker entry points; they
  run as separate processes against a local SQLite file.
- SQLite limits multi-node write scaling. If deployment later requires multiple
  writers, the persistence adapter and ADR 0003 must be revisited.
- Package boundaries are enforced by review and linting conventions rather than
  a heavyweight build graph.
- Cross-boundary changes (for example a new domain primitive used by API and
  web) are explicit workspace changes, not copy-paste.

## Alternatives considered

- **Microservices (API, indexer, reconciler as separate services):** rejected.
  Rejected for the initial scope because it adds network failure modes,
  distributed transactions, deployment overhead, and duplicated infrastructure
  before there is independent scaling demand.
- **Single Next.js full-stack app:** rejected. Long-running workers, explicit
  database ownership, and a stable API boundary are better served by a separate
  Fastify service.
- **Separate `packages/database` and `packages/config` now:** rejected. Only the
  API consumes them today; extracting later is straightforward if a real second
  consumer appears.
- **Turborepo/Nx:** rejected as unnecessary build-graph overhead for four small
  workspaces; pnpm recursive scripts are sufficient and transparent.
