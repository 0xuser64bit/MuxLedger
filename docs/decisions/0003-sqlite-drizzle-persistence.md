# ADR 0003: SQLite, Drizzle ORM, and Explicit Migrations

- Status: Accepted
- Date: 2026-12-16
- Verified versions: drizzle-orm 0.45.4, drizzle-kit 0.31.11, better-sqlite3
  13.2.0, @types/better-sqlite3 9.6.0

## Context

The initial product scope is a single-node system on Stellar testnet. Future
payment-event ingestion needs reliable, transactional local persistence with
idempotency keys so duplicate delivery cannot double-apply a payment. The
foundation needs a working database setup and migration convention without
inventing product tables. A relational store is preferred because attribution
and reconciliation are inherently relational and need constraints/transactions.

Drizzle ORM's current stable release (0.45.4) supports the proven
`better-sqlite3` driver. Its built-in `node:sqlite` driver exists only in
1.0.0 pre-releases and was rejected for production foundation code.

## Decision

- Use **SQLite** as the initial database, stored as a local file configured by
  `DATABASE_PATH` (default `./data/muxledger.db`), with `:memory:` supported for
  tests.
- Use **Drizzle ORM** with **`better-sqlite3`**. The driver is synchronous and
  battle-tested; pnpm is configured to allow only this native dependency (plus
  other explicitly required tooling such as `esbuild`/`sharp`) to run install
  scripts.
- Connection setup enables `PRAGMA foreign_keys = ON`, `PRAGMA busy_timeout =
5000`, and WAL journal mode for file-backed databases.
- **Schema location:** `apps/api/src/db/schema.ts`, initially empty. Generated
  SQL and Drizzle metadata live in `apps/api/drizzle/` and are committed.
- **Migration commands:** `pnpm db:generate` runs `drizzle-kit generate`;
  `pnpm db:migrate` runs the API migration entry point. Migrations are explicit
  and never applied automatically when the server or worker starts.
- **Migration discipline:** never edit an applied migration; create a new one.
  Review generated SQL (especially destructive or table-rebuild operations)
  before committing. Backfill strategies must be safe for existing data.
- **Type conventions for future product tables:**
  - 64-bit multiplexing identifiers and other `uint64` values are stored as
    canonical decimal `TEXT` (SQLite integers are signed 64-bit and JS numbers
    lose precision) or, where integer arithmetic is essential, as non-negative
    integer columns with explicit range checks. In application code they remain
    `Uint64String`, never `number`.
  - Stellar addresses and transaction/event identifiers are canonical `TEXT`.
  - Financial token amounts use exact integer representation (for example
    `TEXT` for signed 128-bit values or verified-range integer columns); no
    `REAL` columns, no floating-point arithmetic.
  - Idempotency/unique constraints are enforced in the database, not only in
    application checks.
- **No product tables in the foundation.** Schema and migration infrastructure
  are verified with tests and temporary fixtures; the first product table lands
  with its product design and migration.

## Consequences

- SQLite provides simple local development, a single file backup story, and
  transactional idempotency for one writer. It is not suitable for multiple
  application replicas writing concurrently over network storage.
- Synchronous `better-sqlite3` calls must stay short; long-running work belongs
  in the worker and must not block Fastify's event loop for extended periods.
- The native dependency requires prebuilt binaries or a working compiler in CI
  and production images. Node 26 on macOS/Linux is verified locally/in CI.
- WAL mode creates `-wal` and `-shm` sidecar files; backups must include them or
  use SQLite's backup mechanism. These files and local databases are gitignored.
- Migrating to PostgreSQL later (for multi-writer scale) requires a new ADR,
  repository adapter changes, and migration strategy; domain and application
  boundaries should keep SQL dialect specifics inside `apps/api/src/db`.

## Alternatives considered

- **Drizzle 1.0 RC with built-in `node:sqlite`:** rejected — no stable release,
  avoid pre-release ORM in the foundation.
- **`better-sqlite3` via Drizzle stable:** selected.
- **PostgreSQL from day one:** rejected for initial scope; adds service
  operations and credentials without a concrete scaling need.
- **Raw SQL without an ORM:** rejected; Drizzle provides typed schema, migration
  generation, and a small runtime without a heavy query engine.
- **Prisma:** rejected; heavier toolchain/code generation and less direct SQL
  control for SQLite constraints.
- **Auto-migrating on server startup:** rejected; concurrent starts and
  production schema changes need an explicit, observable migration step.
