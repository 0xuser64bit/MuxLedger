# Component Responsibilities

This document describes the implemented system. Anything marked Future is
reserved scope and must not be created speculatively.

## `apps/api` — backend application

One Node.js package with separate HTTP, worker, and migration/backup CLI entry
points, shipped as one Docker image.

### Foundation and shared infrastructure

| Component                             | Status      | Responsibility                                                                                                                                                                                                                                                                          |
| ------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/server.ts`                       | Implemented | Validates config, opens SQLite, builds Fastify app, listens on `HOST`/`PORT`, handles `SIGINT`/`SIGTERM`, closes Fastify (and DB via hook).                                                                                                                                             |
| `src/app.ts`                          | Implemented | Fastify factory with Pino logger, UUID request IDs, 64 KiB body limit, `x-request-id`, security headers (`nosniff`, frame deny, referrer), `cache-control: no-store` on `/v1`, centralized error/not-found handlers, DB close hook, public health routes, `/v1` plugin. No port opened. |
| `src/config/env.ts`                   | Implemented | Zod startup config validation: server, DB, API token, testnet/contract/asset/SAC IDs, RPC URL, ingestion options. Production rejects example placeholders. Errors echo variable names/issue codes, not raw values.                                                                      |
| `src/config/load-dotenv.ts`           | Implemented | Loads local `.env` if present using Node's loader; existing environment variables win.                                                                                                                                                                                                  |
| `src/config/load-runtime-config.ts`   | Implemented | Shared entry-point config loading with sanitized stderr errors and exit code.                                                                                                                                                                                                           |
| `src/config/check-env.ts`             | Implemented | `pnpm env:check` CLI validation without opening resources.                                                                                                                                                                                                                              |
| `src/lib/logger.ts`                   | Implemented | Pino JSON logger with service/env metadata, ISO timestamps, synchronous stdout writes for shutdown reliability, redaction of auth/cookie/token/password/secret/key/seed/mnemonic fields.                                                                                                |
| `src/lib/errors.ts`                   | Implemented | `AppError` (public safe code/message/status) and standard error envelope. Unexpected errors become generic 500s.                                                                                                                                                                        |
| `src/lib/validation.ts`               | Implemented | Zod parsing that maps failures to safe 400 `validation_error` without echoing input.                                                                                                                                                                                                    |
| `src/routes/health.ts`                | Implemented | Public `GET /health` liveness and `GET /ready` SQLite `SELECT 1` readiness (`503` generic on failure).                                                                                                                                                                                  |
| `src/db/client.ts`                    | Implemented | `better-sqlite3` connection + Drizzle wrapper, parent directory creation, `foreign_keys=ON`, `busy_timeout=5000`, WAL for files, `ping()`/idempotent `close()`.                                                                                                                         |
| `src/db/errors.ts`                    | Implemented | Detects SQLite unique/primary-key constraint violations for 409/retry mappings.                                                                                                                                                                                                         |
| `src/db/schema.ts`                    | Implemented | Tables `customers`, `invoices`, `destinations`, `chain_payments`, `ingestion_cursors` (next ledger + last-writer telemetry) with FKs/indexes/unique constraints.                                                                                                                        |
| `src/db/migrate.ts`, `migrate-cli.ts` | Implemented | Drizzle migration runner/folder resolver and explicit `pnpm db:migrate` CLI. Never auto-runs at server/worker boot.                                                                                                                                                                     |
| `src/db/backup-cli.ts`                | Implemented | Explicit online SQLite backup using better-sqlite3's backup API; rejects missing destination, same path, or in-memory DB; logs target path only. `pnpm db:backup`.                                                                                                                      |
| `drizzle/`                            | Implemented | Committed migrations `0000_baseline`, `0001_customers_invoices_destinations`, `0002_chain_payments_and_cursors`, `0003_ingestion_telemetry`, `0004_operator_read_model_indexes` plus journal/snapshots.                                                                                 |

### Product modules

| Component                                                        | Status      | Responsibility                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/modules/auth/bearer.ts`                                     | Implemented | Constant-time bearer token check (SHA-256 digests + `timingSafeEqual`), `/v1` 401 envelope + `WWW-Authenticate: Bearer`; never logs token/header.                                                                                                                                                                                                                                                 |
| `src/modules/customers/service.ts`, `routes.ts`                  | Implemented | Create customer, list customers in creation order, get customer; trimmed name, optional unique external reference; 409 on duplicate ref; UUID validation for reads.                                                                                                                                                                                                                               |
| `src/modules/invoices/service.ts`, `routes.ts`                   | Implemented | Create invoice for an existing customer with unique reference, configured SAC asset ID, exact positive `i128` base-unit amount stored as string. Read/list routes live in reconciliation.                                                                                                                                                                                                         |
| `src/modules/destinations/service.ts`, `routes.ts`               | Implemented | Issue immutable CAP-84 destination: random CSPRNG `uint64` decimal ID, collision retry (max 5) against destinations and ingested payments, SDK `W...` formatting, optional invoice with derived/matched customer, DB unique constraints. List/filter by `customerId`/`invoiceId`, get by id. No update/delete.                                                                                    |
| `src/modules/ingestion/errors.ts`, `service.ts`, `stream-key.ts` | Implemented | Worker ingestion: cursor init/retention checks, confirmation-lagged range scans, official SDK RPC calls, strict event classification/verification, `getTransaction` SUCCESS/ledger/hash checks, atomic idempotent payment insertion, cursor advance only after complete scan, last-writer telemetry (status/error code/RPC ledgers) on idle, processed, and failed polls, structured logs/counts. |
| `src/modules/reconciliation/service.ts`, `routes.ts`             | Implemented | Derived invoice paid/outstanding/status from verified payments joined via destinations, invoice listing with two-query exact aggregation, invoice get, payment listing with `invoiceId`/`customerId`/`destinationId`/`unmatched` filters and validated `limit`/`offset`.                                                                                                                          |
| `src/modules/operator/service.ts`, `routes.ts`                   | Implemented | Read-only `/v1/operator/{overview,customers,invoices,destinations,payments}` read model: joined display labels, Unicode-aware literal search, status/attribution filters, newest-first pagination (25 default, 100 max), q-aware counts, and exact bigint/decimal totals via SQLite aggregate helper.                                                                                             |
| `src/modules/status/service.ts`, `routes.ts`                     | Implemented | Read-only authenticated `GET /v1/status`: configured network/contract/SAC/RPC, ingestion enabled/poll interval/lag/stream key, and cursor telemetry with parsed poll status. Never calls RPC or mutates state.                                                                                                                                                                                    |
| `src/routes/v1.ts`                                               | Implemented | Creates product services with injectable runtime defaults, registers bearer-protected `/v1` plugin and all product routes.                                                                                                                                                                                                                                                                        |

### Worker runtime

| Component               | Status      | Responsibility                                                                                                                                                                                                                                                                      |
| ----------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/worker/runtime.ts` | Implemented | Verifies DB readiness, logs start; runs optional sequential ingestion polls (never overlapping, error logged and retried), keeps process alive via interval, aborts between requests on stop, waits for in-flight poll, closes DB idempotently. Logs disabled ingestion explicitly. |
| `src/worker/main.ts`    | Implemented | Worker process entry: config/env, DB, optional RPC client + `IngestionService` only when `INGESTION_ENABLED=true`, runtime, keepalive until SIGINT/SIGTERM, fail-fast startup error logging.                                                                                        |

### HTTP surface

- Public: `GET /health`, `GET /ready`.
- Bearer-protected (`/v1`):
  - `POST /v1/customers`, `GET /v1/customers`, `GET /v1/customers/:id`
  - `POST /v1/invoices`, `GET /v1/invoices`, `GET /v1/invoices/:id`
  - `POST /v1/destinations`, `GET /v1/destinations` (filters), `GET /v1/destinations/:id`
  - `GET /v1/payments` (filters + pagination)
  - `GET /v1/operator/overview`, `/operator/customers`, `/operator/invoices`, `/operator/destinations`, `/operator/payments` (paginated read model)
  - `GET /v1/status`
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

## `apps/web` — authenticated operator console

| Component                                                                 | Status      | Responsibility                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/config/env.ts`                                                       | Implemented | Server-side validation for `API_BASE_URL`, server-only `API_ACCESS_TOKEN`, `DASHBOARD_PASSWORD`, `SESSION_SECRET`, optional paired `ASSET_CODE`/`ASSET_DECIMALS`; production rejects example secrets and non-loopback HTTP API URLs; errors list names only.                                           |
| `src/lib/server/session.ts`                                               | Implemented | HMAC-SHA256 `v1.payload.signature` session tokens (12h expiry, random `jti`), constant-time verification/password compare, strict same-origin `safeNextPath`, hardened cookie options.                                                                                                                 |
| `src/lib/server/rate-limit.ts`, `login-limiter.ts`                        | Implemented | In-memory per-instance login throttle (8 failures/10 min, bounded keys) keyed by hashed proxy client address; never stores raw IPs.                                                                                                                                                                    |
| `src/proxy.ts`, `src/lib/server/auth.ts`, `console.ts`, `operator-api.ts` | Implemented | Proxy verifies session on document navigation and preserves `next` deep links; layout/pages/actions re-check env/session; server-only API client construction, safe error mapping, console context.                                                                                                    |
| `src/lib/api-client.ts`                                                   | Implemented | Typed server-side client for all `/v1` calls with bearer header, timeout/abort, `no-store`, Zod response validation, safe error envelope mapping, and query builders.                                                                                                                                  |
| `src/lib/amount.ts`                                                       | Implemented | Exact string/`bigint` formatting, decimal input parsing to base units, progress percentages, date/relative formatting, middle truncation. No floating-point money.                                                                                                                                     |
| `src/lib/console.ts`                                                      | Implemented | Pure attribution classification, newest-first sorting, query builders, explorer URLs, and honest ingestion summary/staleness derivation.                                                                                                                                                               |
| `src/lib/server/action-validation.ts`                                     | Implemented | Server-action Zod validation/field errors and decimal-to-base-unit parsing for customer/invoice/destination forms.                                                                                                                                                                                     |
| `src/app/login/`                                                          | Implemented | Branded login page, password form with show/hide, server actions for sign-in/logout, safe error/config states, already-authenticated redirect.                                                                                                                                                         |
| `src/app/(console)/layout.tsx`, `not-found.tsx`                           | Implemented | Protected console shell with responsive sidebar/mobile navigation (focus trap, scroll lock, pending link indicators), log out action, and in-shell not-found view. Route transitions keep the current view until RSC data commits; links disable eager prefetch and announce pending state.            |
| `src/app/(console)/` pages                                                | Implemented | Overview position/ingestion/recent payments; invoices list/filter/new/detail; customers list/new/detail; destinations list/new/detail; payments attribution filters/search; network configuration/telemetry/boundaries. All server-rendered and dynamic; mutations call server actions and revalidate. |
| `src/app/actions/`                                                        | Implemented | Session-guarded server actions for create customer, create invoice, inline issue invoice destination, and create destination; validate inputs, map API conflicts safely, revalidate relevant pages, redirect on creates.                                                                               |
| `src/components/`                                                         | Implemented | Accessible buttons, copy-to-clipboard with live status, submit pending state, refresh transition button, QR rendering via `uqr`, shared headings/panels/badges/empty/error/form primitives, inline SVG icons, CSS Modules with self-hosted Fontsource variable fonts.                                  |
| `src/app/error.tsx`, `not-found.tsx`                                      | Implemented | Root error boundary (generic copy, no raw error details) and root 404 page.                                                                                                                                                                                                                            |
| `next.config.ts`                                                          | Implemented | Disabled `x-powered-by`, strict mode, dev indicators/agent files disabled, security headers (CSP frame/base/form/object, frame deny, nosniff, referrer, permissions, HSTS).                                                                                                                            |

The web app never imports SQLite/Drizzle modules or `@stellar/stellar-sdk`; it
communicates with the API only over HTTP using the server-only token. Browser
code never receives tokens, passwords, signing secrets, or raw API errors.

## `contracts` — on-chain workspace

| Component                      | Status      | Responsibility                                                                                                                                                                           |
| ------------------------------ | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace/crate/rust-toolchain | Implemented | Rust 1.99.1, Soroban SDK 30.0.0, Stellar CLI 30.1.0, `wasm32v1-none`. Constructor-only `muxledger-contract` shell + registration test/snapshot; built only via `stellar contract build`. |

No product contract methods, storage, events, auth, or funds logic exist. The
deployed pooled testnet contract is the constructor-only shell; payments use
the existing native XLM SAC and CAP-84 destination semantics. Adding contract
logic requires a new ADR + threat model + security review.

## Deployment components

| Component                   | Status      | Responsibility                                                                                                                                                               |
| --------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/Dockerfile`       | Implemented | Node 26 multi-stage image: pnpm frozen install + native build tools, API/worker bundles, runtime as non-root `node` user with built artifacts and migrations.                |
| `docker-compose.deploy.yml` | Implemented | API + worker services sharing `./data` SQLite volume; API bound to `127.0.0.1:4410` with healthcheck; `NODE_ENV=production`; bounded JSON logs; worker waits for API health. |
| Caddy (Oracle VM)           | Deployed    | TLS/ACME termination and HSTS reverse proxy to loopback API port.                                                                                                            |
| Vercel (web)                | Deployed    | Next.js hosting with Root Directory `apps/web`, server-only environment variables, HTTPS and security headers.                                                               |

## Shared response conventions

- Health: `{ "status": "ok", "service": "muxledger-api" }`
- Ready: `{ "status": "ready", "checks": { "database": "ok" } }` or 503
  `{ "status": "not_ready", "checks": { "database": "error" } }`
- Errors: `{ "error": { "code", "message", "requestId" } }`
- All IDs/amounts/addresses cross boundaries as canonical strings. Items and
  fields use camelCase JSON; DB columns use snake_case.
