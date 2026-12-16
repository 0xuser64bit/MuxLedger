# Component Responsibilities

This document describes the implemented system. Anything marked Future is
reserved scope and must not be created speculatively.

## `apps/api` — backend application

One Node.js package with separate HTTP, worker, and migration CLI entry points.

### Foundation and shared infrastructure

| Component                                    | Status      | Responsibility                                                                                                                                                                                                     |
| -------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/server.ts`                              | Implemented | Validates config, opens SQLite, builds Fastify app, listens on `HOST`/`PORT`, handles `SIGINT`/`SIGTERM`, closes Fastify (and DB via hook).                                                                        |
| `src/app.ts`                                 | Implemented | Fastify factory with Pino logger, UUID request IDs, `x-request-id` response header, centralized error/not-found handlers, DB close-on-close hook, public health routes, `/v1` product plugin. No port opened.      |
| `src/config/env.ts`                          | Implemented | Zod startup config validation: server, DB, API token, testnet/contract/asset/SAC IDs, RPC URL, ingestion options. Production rejects example placeholders. Errors echo variable names/issue codes, not raw values. |
| `src/config/load-dotenv.ts`                  | Implemented | Loads local `.env` if present using Node's loader; existing environment variables win.                                                                                                                             |
| `src/config/load-runtime-config.ts`          | Implemented | Shared entry-point config loading with sanitized stderr errors and exit code.                                                                                                                                      |
| `src/config/check-env.ts`                    | Implemented | `pnpm env:check` CLI validation without opening resources.                                                                                                                                                         |
| `src/lib/logger.ts`                          | Implemented | Pino JSON logger with service/env metadata, ISO timestamps, synchronous stdout writes for shutdown reliability, redaction of auth/cookie/token/password/secret/key/seed/mnemonic fields.                           |
| `src/lib/errors.ts`                          | Implemented | `AppError` (public safe code/message/status) and standard error envelope. Unexpected errors become generic 500s.                                                                                                   |
| `src/lib/validation.ts`                      | Implemented | Zod parsing that maps failures to safe 400 `validation_error` without echoing input.                                                                                                                               |
| `src/routes/health.ts`                       | Implemented | Public `GET /health` liveness and `GET /ready` SQLite `SELECT 1` readiness (`503` generic on failure).                                                                                                             |
| `src/db/client.ts`                           | Implemented | `better-sqlite3` connection + Drizzle wrapper, parent directory creation, `foreign_keys=ON`, `busy_timeout=5000`, WAL for files, `ping()`/idempotent `close()`.                                                    |
| `src/db/errors.ts`                           | Implemented | Detects SQLite unique/primary-key constraint violations for 409/retry mappings.                                                                                                                                    |
| `src/db/schema.ts`                           | Implemented | Tables `customers`, `invoices`, `destinations`, `chain_payments`, `ingestion_cursors` with FKs/indexes/unique constraints.                                                                                         |
| `src/db/migrate.ts`, `src/db/migrate-cli.ts` | Implemented | Drizzle migration runner/folder resolver and explicit `pnpm db:migrate` CLI. Never auto-runs at server/worker boot.                                                                                                |
| `drizzle/`                                   | Implemented | Committed migrations `0000_baseline`, `0001_customers_invoices_destinations`, `0002_chain_payments_and_cursors` plus journal/snapshots.                                                                            |

### Product modules

| Component                                            | Status      | Responsibility                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/modules/auth/bearer.ts`                         | Implemented | Constant-time bearer token check (SHA-256 digests + `timingSafeEqual`), `/v1` 401 envelope + `WWW-Authenticate: Bearer`; never logs token/header.                                                                                                                                                     |
| `src/modules/customers/service.ts`, `routes.ts`      | Implemented | Create/list-get customer; trimmed name, optional unique external reference; 409 on duplicate ref; UUID validation for reads.                                                                                                                                                                          |
| `src/modules/invoices/service.ts`, `routes.ts`       | Implemented | Create invoice for an existing customer with unique reference, configured SAC asset ID, exact positive `i128` base-unit amount stored as string. Read routes live in reconciliation.                                                                                                                  |
| `src/modules/destinations/service.ts`, `routes.ts`   | Implemented | Issue immutable CAP-84 destination: random CSPRNG `uint64` decimal ID, collision retry (max 5) against destinations and ingested payments, SDK `W...` formatting, optional invoice with derived/matched customer, DB unique constraints. No update/delete.                                            |
| `src/modules/ingestion/errors.ts`, `service.ts`      | Implemented | Worker ingestion: cursor init/retention checks, confirmation-lagged range scans, official SDK RPC calls, strict event classification/verification, `getTransaction` SUCCESS/ledger/hash checks, atomic idempotent payment insertion, cursor advance only after complete scan, structured logs/counts. |
| `src/modules/reconciliation/service.ts`, `routes.ts` | Implemented | Derived invoice paid/outstanding/status from verified payments joined via destinations, invoice listing, payment listing including unmatched/customer-only attribution.                                                                                                                               |
| `src/routes/v1.ts`                                   | Implemented | Creates product services with injectable runtime defaults, registers encrypted plugin scope with `/v1` prefix, bearer hook, and all product routes.                                                                                                                                                   |

### Worker runtime

| Component               | Status      | Responsibility                                                                                                                                                                                                                                                                      |
| ----------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/worker/runtime.ts` | Implemented | Verifies DB readiness, logs start; runs optional sequential ingestion polls (never overlapping, error logged and retried), keeps process alive via interval, aborts between requests on stop, waits for in-flight poll, closes DB idempotently. Logs disabled ingestion explicitly. |
| `src/worker/main.ts`    | Implemented | Worker process entry: config/env, DB, optional RPC client + `IngestionService` only when `INGESTION_ENABLED=true`, runtime, keepalive until SIGINT/SIGTERM, fail-fast startup error logging.                                                                                        |

### HTTP surface

- Public: `GET /health`, `GET /ready`.
- Bearer-protected (`/v1`):
  - `POST /v1/customers`, `GET /v1/customers/:id`
  - `POST /v1/invoices`, `GET /v1/invoices`, `GET /v1/invoices/:id`
  - `POST /v1/destinations`, `GET /v1/destinations/:id`
  - `GET /v1/payments`
- Error envelope for `AppError`/global failures:
  `{ "error": { "code", "message", "requestId" } }`; product codes include
  `validation_error`, `unauthorized`, `customer_not_found`, `customer_exists`,
  `invoice_not_found`, `invoice_exists`, `destination_not_found`,
  `customer_invoice_mismatch`, `destination_allocation_failed`.

### Backend conventions

- Config validated once; services inject DB/clock/id generators for deterministic tests.
- Handlers validate/parse, call services, return typed results. No raw third-party errors/SQL/driver messages to clients.
- Logging structured via `request.log`/injected logger; never log token/header/raw ScVal payloads.
- Worker never imports Fastify route modules; it shares persistence/domain/adapter code.
- Migrations explicit; never edit applied migrations; all schema changes reviewed and tested.
- Only `packages/stellar` imports `@stellar/stellar-sdk` in runtime code. API bundles workspace packages via tsup `noExternal`.

## `packages/domain` — pure primitives

| Component       | Status      | Responsibility                                                                                                                                                                                                               |
| --------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/uint64.ts` | Implemented | `Uint64String`, canonical range `0..18446744073709551615`, `parseUint64`, `isUint64`, `UINT64_MAX`, `DomainError`. No JS number conversion.                                                                                  |
| `src/amount.ts` | Implemented | `I128Amount`, positive range `1..170141183460469231731687303715884105727` as canonical decimal string, `formatNonNegativeInteger` for `bigint` aggregates, `calculateInvoiceBalance` (`unpaid`/`partial`/`paid`/`overpaid`). |
| `src/index.ts`  | Implemented | Public surface.                                                                                                                                                                                                              |

No runtime dependencies, I/O, env, or framework imports. Tests cover boundaries,
overflow, format rejection, non-string inputs, large aggregates, and no echo.

## `packages/stellar` — Stellar/Soroban adapter boundary

| Component           | Status      | Responsibility                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/address.ts`    | Implemented | SDK-validated `parseStellarAddress`, `isContractAddress`, `formatMuxedContractAddress` (canonical CAP-84 `W...`), safe `StellarAddressError`.                                                                                                                                                                                                                                                        |
| `src/sac-events.ts` | Implemented | Strict `parseSacTransferEvent`: validates asset contract/type/success flag, topics (`transfer`, address source, configured destination contract, optional SEP-11 string 4th topic), map fields `amount` i128 positive + `to_muxed_id` u64, rejects duplicates/wrong types/missing required fields, ignores unrelated/plain/non-transfer events, extra keys ignored per SEP-41. Safe `SacEventError`. |
| `src/rpc.ts`        | Implemented | `createSorobanRpcClient` wrapping official `rpc.Server` with timeout/loopback-HTTP rule, normalized validated `getHealth`/`getEvents`/`getTransaction`, safe `StellarRpcError`; no URLs/payloads in errors.                                                                                                                                                                                          |
| `src/testing.ts`    | Test-only   | `@muxledger/stellar/testing` real SDK `ScVal` SAC event fixtures; excluded from runtime imports.                                                                                                                                                                                                                                                                                                     |

Only backend SDK import home. Never trusts SDK error text or ScVal payload input.
No signing, keys, transaction submission, or contract writes.

## `apps/web` — dashboard shell

| Component                                       | Status      | Responsibility                                                                                                                                                           |
| ----------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/app/layout.tsx`, `page.tsx`, `globals.css` | Implemented | Accessible, responsive foundation-status page; dynamic server-rendered API reachability probe; displays placeholder scope accurately. No product workflows or token use. |
| `src/config/env.ts`                             | Implemented | Server-side `API_BASE_URL` validation (HTTP/HTTPS), default local API; no secrets in client bundles.                                                                     |
| `src/lib/api-health.ts`                         | Implemented | Validates `GET /health` response with no-store fetch + 1.5s timeout, maps failures to safe result values.                                                                |
| Future                                          | Not built   | Authenticated product dashboard views for invoices/payments (requires deliberate server-side token handling and UI design).                                              |

## `contracts` — on-chain workspace

| Component                      | Status      | Responsibility                                                                                                                                                                           |
| ------------------------------ | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace/crate/rust-toolchain | Implemented | Rust 1.99.1, Soroban SDK 30.0.0, Stellar CLI 30.1.0, `wasm32v1-none`. Constructor-only `muxledger-contract` shell + registration test/snapshot; built only via `stellar contract build`. |

No product contract methods, storage, events, auth, or funds logic exist. The
initial off-chain slice integrates with existing SAC/pooled contract behavior.
Adding contract logic requires new ADR + threat model + security review.

## Shared response conventions

- Health: `{ "status": "ok", "service": "muxledger-api" }`
- Ready: `{ "status": "ready", "checks": { "database": "ok" } }` or 503
  `{ "status": "not_ready", "checks": { "database": "error" } }`
- Errors: `{ "error": { "code", "message", "requestId" } }`
- All IDs/amounts/addresses cross boundaries as canonical strings. Items and
  fields use camelCase JSON; DB columns use snake_case.
