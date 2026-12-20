---
paths:
  - 'apps/api/src/db/**'
  - 'apps/api/drizzle/**'
  - 'apps/api/drizzle.config.ts'
  - 'packages/**/*.ts'
---

# Database Rules

- Drizzle schema declarations live in `apps/api/src/db/schema.ts`. Product
  schema changes require an explicit migration and tests. Migration `0003`
  adds last-writer telemetry columns to `ingestion_cursors`; migration `0004`
  adds additive read-model ordering indexes. `src/db/client.ts` registers
  per-connection read helpers (`muxledger_contains` literal case-folded search
  and `muxledger_sum_amounts` exact decimal aggregate); they are not schema
  objects. Keep schema/data changes additive and replay-safe.
- Generate migrations with `pnpm db:generate` after editing schema. Commit the
  generated SQL and `drizzle/meta/` journal. Never edit an applied migration;
  create a new migration to correct it.
- Review generated SQL before committing, especially drops, table rebuilds,
  renames, and changes that can lose data. Every migration must be safe for
  existing data and have a rollout/backfill plan when needed.
- Migrations are explicit (`pnpm db:migrate` / migration CLI) and never run
  automatically in API or worker startup. The SQLite path and parent directory
  handling live in `src/db/client.ts` / the migration runner.
- Use `src/db/client.ts` to open connections. Keep SQLite pragmas
  (`foreign_keys = ON`, `busy_timeout`, WAL for file databases) and close the
  connection through its lifecycle API. Tests use temporary or `:memory:`
  databases, never the developer's local data file.
- Store Stellar addresses and transaction/event identifiers as canonical
  `TEXT`. Store `uint64` identifiers as canonical decimal `TEXT` (or verified
  range-checked integer columns where necessary), never as floating-point or
  lossy JS numbers. Amounts use exact integer representation; never `REAL`.
- Enforce idempotency/uniqueness with database constraints in addition to
  application checks. Where a duplicate delivery must have no side effect,
  persist the deduplication record and resulting ledger change in one
  transaction.
- Use the project skill `.claude/skills/database-migration/SKILL.md` for any
  schema or migration change.
