# Data Flows

This document separates flows implemented by the foundation from planned flows
that are **not implemented** and must be designed, threat-modeled, and tested
before any code is written for them.

## Foundation flows (implemented)

### 1. API process startup and shutdown

```text
server.ts
  ├─ loadEnv(process.env) ── invalid? exit non-zero with sanitized message
  ├─ createLogger(config) ── structured JSON, secret redaction
  ├─ createDatabase(config.databasePath) ── opens SQLite, sets pragmas
  ├─ buildApp({ config, logger, database })
  │    ├─ registers request ID + logging + error/not-found handlers
  │    ├─ registers GET /health and GET /ready
  │    └─ onClose closes database
  ├─ app.listen({ host, port })
  └─ SIGINT/SIGTERM → app.close() → flush logs → exit
```

The server does **not** apply migrations automatically. Migrations are run as an
explicit operator/developer step before starting a new version.

### 2. Health and readiness probes

- `GET /health` is a pure liveness check. It does not touch the database and
  returns HTTP 200 with `{ status: "ok", service: "muxledger-api" }`.
- `GET /ready` runs `SELECT 1` against SQLite through the database client. On
  success it returns HTTP 200 with
  `{ status: "ready", checks: { database: "ok" } }`. On failure it logs the
  underlying error server-side and returns HTTP 503 with
  `{ status: "not_ready", checks: { database: "error" } }`, without exposing
  driver details.

### 3. Request error handling

```text
route/service throws
  ├─ AppError → HTTP status + { error: { code, message, requestId } }
  └─ unknown  → 500 + { error: { code: "internal_error", message:
                 "An unexpected error occurred", requestId } }
                 + server-side error log with cause
```

Not-found routes return HTTP 404 with code `not_found` in the same envelope.

### 4. Database migration

```text
edit src/db/schema.ts
  └─ pnpm db:generate (drizzle-kit generate)
       └─ SQL + meta journal written under apps/api/drizzle/
            └─ review SQL, commit
                 └─ pnpm db:migrate
                      └─ drizzle migrator applies pending migrations
                         in order and records them in SQLite
```

The migration runner opens the configured SQLite path, creates the parent
directory if needed, applies pending migrations, logs a completion event, and
closes the connection. Products of future `drizzle-kit generate` runs must be
reviewed like source code; destructive SQL requires an explicit rollout plan.

### 5. Worker process lifecycle

```text
worker/main.ts
  ├─ loadEnv + createLogger
  ├─ startWorker({ logger }) → logs worker.started
  └─ SIGINT/SIGTERM → worker.stop() → logs worker.stopped → exit
```

The foundation worker performs no database writes, polling, scheduling, or
network calls. It establishes the process boundary and shutdown semantics only.

### 6. Dashboard reachability probe

The Next.js page is dynamically rendered on the server. It validates its
server-side `API_BASE_URL`, calls the API's `GET /health` with a short timeout,
validates the response shape, and renders one of: reachable, unreachable, or
unexpected response. Failures are contained in the result value; no secrets or
stack traces are sent to the browser. `next build` does not require a running
API.

### 7. Contract toolchain verification

```text
contracts/
  ├─ cargo fmt --all --check
  ├─ cargo clippy --workspace --all-targets -- -D warnings
  ├─ cargo test --workspace        (native Soroban test environment)
  └─ stellar contract build        (WASM for wasm32v1-none)
```

The scaffold contract is registered in a unit test to prove the SDK works. It
exposes no product interface and emits no events.

## Planned product flows (not implemented)

These flows are described to preserve architectural boundaries. They are not
permission to implement them during foundation work.

### A. Virtual destination issuance — planned

1. An operator requests a virtual payment destination for a customer/invoice.
2. The application allocates a `uint64` multiplexing identifier and forms a
   `W...` address with the configured contract's `C...` address using the
   Stellar SDK (or stores the identifier and derives the address).
3. The canonical `W...` string, identifier, contract, network, and association
   are persisted atomically with uniqueness constraints preventing identifier
   reuse or duplicate assignment.
4. The API returns the canonical address and metadata.

Open design questions deferred to product design: identifier allocation
strategy, collision/retry semantics, key rotation/addressing stability, and
audit trail. A `W...` address is not registered on-chain; no on-chain
transaction is required merely to issue one.

### B. Payment event ingestion — planned

```text
Stellar RPC (untrusted external input)
  │  getEvents / getTransaction / ledger data
  ▼
packages/stellar adapter
  │  decode XDR/ScVal with official SDK; extract transaction hash, ledger,
  │  contract address, asset, amount (integer), topics, to_muxed_id
  ▼
verification
  │  confirm configured network, contract, supported SAC, successful tx,
  │  expected event semantics, and finality/reorg policy
  ▼
idempotent application service
  │  single SQLite transaction: unique event identity + ledger effect
  │  duplicate delivery = no-op; crash/retry = safe replay
  ▼
reconciliation state (future) → future dashboard/readouts
```

Key constraints to carry into that design:

- Soroban RPC `getEvents` has a limited retention window and pagination/start
  ledger semantics; a durable cursor/backfill strategy is required before live
  ingestion. Retrieval details must be verified against current official docs.
- CAP-84 SAC `transfer` events put the non-muxed `to` contract in the topic and
  carry the identifier in the event data as `to_muxed_id`. Event payloads must
  be decoded with the SDK/XDR types, not string matching.
- Delivery is at-least-once. A stable idempotency key derived from verified
  chain identity (for example transaction hash plus event/operation position)
  must be persisted in the same transaction as the resulting ledger change.
- A hash alone is not proof of success; verification must check transaction
  status, ledger inclusion, contract/asset addresses, and amount semantics.
- Reorg/ledger-finality handling, gaps in cursors, and failed/retried processing
  must be explicit states, not silent skips.
- No `W...` destination metadata is needed to receive a payment; receiving to
  an unknown or inactive `W...` still credits the underlying contract (unless
  the contract itself rejects it). Attribution policy for unknown identifiers is
  a product decision.

### C. Reconciliation — planned

Reconciliation will compare verified incoming transfers (grouped by contract,
asset, and `to_muxed_id`, with sender/memo context when available) against
expected receivables and destination attribution. It must model partial
payments, overpayments, multiple payments per invoice, reversals/corrections
where applicable, and unmatched payments without mutating on-chain truth. The
off-chain attributed total must be reconciled against on-chain contract balance
separately; it is not equivalent by definition because the pool can hold funds
for unknown, inactive, or non-MuxLedger transfers, or transfers of other assets.

### D. Webhook delivery — planned

Future delivery will be at-least-once and idempotent for subscribers, with
signed payloads, retry/backoff, secret rotation, and dead-letter handling. No
delivery infrastructure is part of the foundation.
