# Component Responsibilities

This document describes the planned layout of each workspace. Components marked
**(foundation)** exist after the foundation commits; everything else is reserved
space for future product work and must not be created speculatively.

## `apps/api` — backend application

A single Node.js package with two entry points.

| Component                           | Status     | Responsibility                                                                                                                                                                 |
| ----------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/server.ts`                     | Foundation | Loads configuration, creates the database and Fastify app, starts listening, and performs graceful shutdown on `SIGINT`/`SIGTERM`.                                             |
| `src/app.ts`                        | Foundation | Builds the Fastify instance with logger, request IDs, centralized error/not-found handlers, and route registration. Exported for injection-based tests without opening a port. |
| `src/config/env.ts`                 | Foundation | Validates `process.env` with Zod at process startup. Fails fast with actionable, secret-free messages. Exports a typed configuration object.                                   |
| `src/config/check-env.ts`           | Foundation | CLI entry for local environment validation without starting the server.                                                                                                        |
| `src/config/load-dotenv.ts`         | Foundation | Loads a local `.env` when present via Node's built-in loader; existing process environment variables take precedence.                                                          |
| `src/config/load-runtime-config.ts` | Foundation | Shared entry-point helper that validates configuration and writes sanitized failures to stderr before resources are opened.                                                    |
| `src/lib/logger.ts`                 | Foundation | Creates the structured Pino logger with service metadata, ISO timestamps, and redaction paths for credentials.                                                                 |
| `src/lib/errors.ts`                 | Foundation | Defines the application error model (`AppError` with safe code/message/status) used by routes and the centralized error handler.                                               |
| `src/db/client.ts`                  | Foundation | Opens SQLite with `better-sqlite3`, enables WAL (file databases), foreign keys, and a busy timeout, wraps it with Drizzle, and exposes a minimal `ping()`/`close()` lifecycle. |
| `src/db/schema.ts`                  | Foundation | Drizzle schema module. Empty during the foundation; future product tables are declared here and migrated explicitly.                                                           |
| `src/db/migrate.ts`                 | Foundation | Migration runner and migrations-folder resolver. Applies committed SQL in journal order; never executed automatically by the server.                                           |
| `src/db/migrate-cli.ts`             | Foundation | Explicit migration CLI entry point (`pnpm db:migrate`); validates configuration, applies pending migrations, logs the result, and closes the database.                         |
| `src/routes/health.ts`              | Foundation | `GET /health` liveness and `GET /ready` readiness (database `SELECT 1`). Responses use a stable envelope and do not leak internals.                                            |
| `src/worker/runtime.ts`             | Foundation | Worker lifecycle object: logs start/stop, exposes idempotent `stop()`. Contains no polling, queues, or ingestion work.                                                         |
| `src/worker/main.ts`                | Foundation | Worker process entry point: loads validated configuration and logger, starts the runtime, and handles shutdown signals.                                                        |
| `src/modules/*`                     | Future     | Product application modules. Each module owns its routes/service/repository boundaries and must not bypass `packages/domain`.                                                  |
| `drizzle/`                          | Foundation | Committed Drizzle migrations and metadata. Generated, reviewed, and applied explicitly.                                                                                        |

### Backend conventions

- **Transport stays thin.** Fastify handlers validate input, call application
  services, and map results/errors. Business rules do not live in route files.
- **Configuration is injected.** Modules accept typed configuration/dependencies
  rather than reading `process.env` directly, which keeps tests deterministic.
- **Logging is structured.** Log JSON events with context; never interpolate
  secrets, private keys, raw authorization headers, or sensitive payloads.
- **Errors are centralized.** Expected failures throw `AppError` with a stable
  code and safe message. The error handler maps unknown errors to a generic
  `internal_error` response and logs the underlying cause server-side.
- **The worker is not an HTTP server.** It shares domain/persistence code but
  never imports Fastify route modules. Background work must be idempotent and
  interruptible once implemented.
- **Migrations are explicit.** The API process never auto-migrates on boot.
  Runtime database roles and deployment steps are separate concerns.

## `packages/domain` — domain primitives

The domain package is pure TypeScript with no runtime dependencies.

| Component       | Status     | Responsibility                                                                                                                                                                                                                              |
| --------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/uint64.ts` | Foundation | Canonical decimal `uint64` identifier type (`Uint64String`), bounds (`0`–`18446744073709551615`), parser, and validation error. Rejects leading zeros, negatives, fractions, whitespace, and overflow; never returns a JavaScript `number`. |
| `src/index.ts`  | Foundation | Public package surface.                                                                                                                                                                                                                     |

Future product concepts (destinations, customers, invoices, balances, money
amounts, reconciliation states) will be added here only when their requirements
are designed. In particular, monetary types must be integer/bigint based and
must never use floating-point arithmetic.

Rules:

- No Fastify, Drizzle, Pino, Zod, Stellar SDK, environment, filesystem, or
  network imports.
- Pure, deterministic functions and types. Input validation errors are explicit.
- Identifiers crossing persistence, HTTP, or logs remain canonical decimal
  strings.

## `packages/stellar` — Stellar integration boundary

All direct imports of `@stellar/stellar-sdk` in backend code belong here.

| Component        | Status     | Responsibility                                                                                                                                                                                                                                                                                                            |
| ---------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/address.ts` | Foundation | `parseStellarAddress()` uses the official SDK `Address` and strkey validation (never prefix slicing). Supports account, contract, muxed account, and CAP-84 muxed contract addresses; returns canonical address, base address, and a domain-validated `muxedId` for `W...` inputs. Wraps SDK errors in a safe error type. |
| `src/index.ts`   | Foundation | Public adapter surface.                                                                                                                                                                                                                                                                                                   |

Future adapters (RPC event decoding, transaction/event verification, network
configuration) belong here, behind narrow interfaces. Adapters must not persist
data or contain reconciliation policy. Protocol behavior must be verified against
the official Stellar documentation MCP and official SDK releases, not assumed
from tutorials.

## `apps/web` — dashboard

Next.js App Router using React Server Components by default.

| Component                                                       | Status     | Responsibility                                                                                                                    |
| --------------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css` | Foundation | Accessible foundation status shell showing product identity, foundation scope, and backend reachability. No product workflows.    |
| `src/config/env.ts`                                             | Foundation | Server-side environment validation for `API_BASE_URL`; defaults to local development API. Never exposes secrets to the browser.   |
| `src/lib/api-health.ts`                                         | Foundation | Fetches and validates the API `/health` response with a short timeout; returns a typed result rather than throwing into the page. |
| `src/app/**` future routes                                      | Future     | Operator-facing workflows that consume the API. No direct database or chain access.                                               |

Rules:

- Server components/client components are separated deliberately; only
  `NEXT_PUBLIC_*` values may reach browser bundles, and secrets never use that
  prefix.
- The dashboard never reads SQLite, signs transactions, or holds private keys.
- UI code calls typed API clients rather than duplicating domain rules.

## `contracts` — on-chain workspace

An independent Rust Cargo workspace. It is not part of the pnpm workspace.

| Component                      | Status     | Responsibility                                                                                                               |
| ------------------------------ | ---------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `Cargo.toml`                   | Foundation | Workspace definition, Soroban SDK workspace dependency, optimized release profiles.                                          |
| `rust-toolchain.toml`          | Foundation | Pins Rust 1.99.1, `rustfmt`, `clippy`, and the `wasm32v1-none` target.                                                       |
| `contracts/muxledger-contract` | Foundation | Minimal `#![no_std]` contract shell with a constructor and no product methods, verifying compilation, tests, and WASM build. |
| Future contract crates         | Future     | Added only after on-chain responsibilities and authorization are designed and reviewed.                                      |

The actual contract responsibilities are intentionally undecided. Many
CAP-84 use cases interact directly with an existing SAC `transfer`; a custom
contract is added only if MuxLedger needs on-chain logic that cannot be satisfied
by the underlying pooled contract account. See [ADR 0005](../decisions/0005-soroban-contract-workspace.md).

## Shared contracts across boundaries

- HTTP errors use `{ "error": { "code": "...", "message": "...", "requestId": "..." } }`.
- Health responses use `{ "status": "ok", "service": "muxledger-api" }` and
  readiness `{ "status": "ready", "checks": { "database": "ok" } }` (or HTTP 503
  with `status: "not_ready"`).
- Stellar addresses crossing any boundary are canonical SDK-validated strings.
- 64-bit identifiers cross boundaries as canonical decimal strings, never
  numbers.
