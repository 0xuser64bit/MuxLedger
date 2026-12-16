# Testing

Testing is part of every change. Write a failing test first for behavior
changes, implement the smallest correct code, confirm green, then refactor. Bug
fixes include a regression test. All tests are hermetic: no live RPC, network,
or real credentials.

## Commands

| Scope                     | Command                                                                         | Notes                                                                 |
| ------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| All JS tests              | `pnpm test`                                                                     | Vitest in every workspace with a `test` script                        |
| API only                  | `pnpm --filter @muxledger/api test`                                             | Config, auth, issuance, ingestion, reconciliation, schema, worker/CLI |
| Web only                  | `pnpm --filter @muxledger/web test`                                             | Env, session, rate-limit, API client, exact formatting, console logic |
| Domain/stellar            | `pnpm --filter @muxledger/domain test`, `pnpm --filter @muxledger/stellar test` | Exact i128/uint64, SDK address/event/RPC boundary                     |
| Single file               | `pnpm --filter @muxledger/api test -- test/ingestion.test.ts`                   | Vitest from the package directory                                     |
| Full JS verification      | `pnpm verify`                                                                   | Format check, lint, typecheck, tests, builds, AI context              |
| Contract tests            | `pnpm contracts:test`                                                           | Native `cargo test` with Soroban `testutils` + snapshot               |
| Contract fmt/clippy/build | `pnpm contracts:fmt`, `contracts:clippy`, `contracts:build`                     | Build requires Stellar CLI 30.x                                       |
| Everything                | `pnpm verify:all`                                                               | JS verification + all contract checks                                 |

## Layout and frameworks

- **TypeScript:** Vitest 5.1.2 per workspace. API/web tests use
  `test/**/*.test.ts`; shared API helpers are `apps/api/test/helpers.ts` (not a
  test file); packages use `src/**/*.test.ts` beside source.
- **RPC event fixtures:** API ingestion/reconciliation tests import
  `makeTestSacTransferEvent` from `@muxledger/stellar/testing`; it builds real
  SDK `ScVal` topics/maps without API tests importing `@stellar/stellar-sdk`
  directly. The testing subpath is test-only and not imported by runtime code.
- **Fake RPC clients:** ingestion tests implement `SorobanRpcClient` with
  scripted health/pages/transactions and assertions on exact `getEvents`
  requests, `getTransaction` calls, cursor state, and stored rows. No fake
  bypasses the real `parseSacTransferEvent` or `IngestionService`.
- **SQLite:** `:memory:` databases with committed migrations applied via
  `migratedTestDatabase()`; `mkdtempSync` temp files for CLI/persistence tests,
  always cleaned up. Never touch `apps/api/data/`.
- **Rust/Soroban:** `cargo test --workspace` with `soroban-sdk` `testutils`;
  generated `test_snapshots/` are committed, reviewed, and excluded from
  Prettier.

## Conventions

- **Deterministic/hermetic.** Inject clocks (`now`), ID generators (`newId`,
  `generateMuxedId`), logger destinations, fetch/RPC clients, and DBs. API tests
  use `app.inject()`; entry-point tests spawn child processes with hard
  timeouts and required test env values.
- **Test failure modes/redaction.** Cover invalid input, missing auth, error
  envelopes, and that tokens/raw input/internal errors never appear in response
  bodies or logs. Auth tests assert the token is never logged; env tests assert
  raw values are not echoed.
- **Exactness boundaries.** Domain tests cover `uint64` 0/7/max/overflow,
  `i128` 0/max/overflow, canonical formatting, non-string inputs, sums beyond
  i128, and invoice status boundaries. Reconciliation tests use
  `9007199254740993` (2^53+1) and uint64-max ids to catch precision loss.
- **Auth/product API.** Tests cover missing/wrong/malformed tokens, case-insensitive
  bearer scheme, constant-time helper behavior indirectly, 401/404/409/400
  envelopes, validation, duplicate refs, customer/invoice derivation/mismatch,
  UUID handling, and deterministic collision retry/exhaustion.
- **Ingestion fail-closed matrix.** Cursor init at latest vs explicit start,
  start outside retention, existing cursor before oldest (gap), confirmation
  lag idle, verified insert+attribution, replay duplicate no-op, unmatched
  payment, ignored event variants, FAILED transaction, NOT_FOUND/ledger/hash
  mismatch, malformed SAC data, pagination/range bounds, repeated cursors,
  page guard, abort-before-work, and worker abort/wait/idempotent stop.
- **Reconciliation.** End-to-end tests create customer/invoice/destination via
  HTTP, ingest verified payments via `IngestionService` with fake RPC, then
  assert unpaid/partial/paid/overpaid, exact large totals, unmatched and
  customer-only exclusion, payment ordering/attribution, and auth/protected
  reads.
- **No product placeholders.** Do not add skipped tests for deferred features
  (webhooks, multi-tenant auth, mainnet, operator dashboard).
- **Protocol fixtures:** verify against official docs/SDK; document provenance.
  Upgrades require updating fixtures/tests and ADRs.

## Current coverage map (346 JS tests + 1 Rust test)

| Area                  | Tests                                                                                                   | What is verified                                                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| API config/env        | `env.test.ts`                                                                                           | Required/optional vars, enums/ranges, token/contract validation, RPC URL rules, ingestion parsing, placeholder production rejection, no raw echo |
| Auth                  | `auth.test.ts`                                                                                          | Bearer enforcement on `/v1`, scheme handling, 401 envelope + header, token not logged, public probes                                             |
| Issuance API          | `issuance-api.test.ts`                                                                                  | Customers, invoices (exact amounts/asset), destinations (customer/invoice/mismatch/collision retry/exhaustion), reads, validation/conflicts      |
| Persistence           | `product-schema.test.ts`, `database.test.ts`, `migrations.test.ts`, `migrate-cli.test.ts`               | Constraints, FK restrict, rollback, exact text preservation, committed migrations/replay, file persistence                                       |
| Ingestion             | `ingestion.test.ts`                                                                                     | Cursor/lag/gaps/pagination/bounds, verification, idempotent replay, unmatched, ignored/failed events, fail-closed errors, collision guard        |
| Reconciliation        | `reconciliation.test.ts`                                                                                | Status derivation, exact big values, unmatched/customer-only exclusion, payment listing/order, auth/404/400                                      |
| Errors/logging/health | `errors.test.ts`, `logger.test.ts`, `health.test.ts`, `load-dotenv.test.ts`, `security-headers.test.ts` | Envelopes, unexpected error hiding, logs redaction, health/ready, env file precedence, headers, 64 KiB body limit                                |
| Operator API          | `operator-api.test.ts`                                                                                  | Customer/destination lists, payment filters/pagination, auth, `/v1/status` cursor telemetry/error codes/idle/retention                           |
| Worker                | `worker.test.ts`, `worker-main.test.ts`                                                                 | Disabled/enabled runtime, sequential polls, error retry, abort/wait/idempotent stop, real child process keepalive/SIGTERM                        |
| Backups               | `backup-cli.test.ts`                                                                                    | Online SQLite backup preserves schema/data; safe failure without destination                                                                     |
| Domain                | 69 tests                                                                                                | `uint64`, `i128`, aggregate/sum, invoice balance status, no floats/numbers                                                                       |
| Stellar adapter       | 51 tests                                                                                                | Address/CAP-84 validation/formatting, SAC event decoding (topics/data/extra keys/malformed), RPC URL/request validation                          |
| Web config/auth       | `env.test.ts`, `session.test.ts`, `rate-limit.test.ts`                                                  | Server env validation/placeholder rejection, HMAC token sign/verify/expiry/tamper, password compare, safe redirects, login throttle              |
| Web API client/data   | `api-client.test.ts`, `action-validation.test.ts`, `amount.test.ts`, `console.test.ts`                  | Bearer/typed responses/error mapping/timeouts, form→base-unit validation, exact string formatting, attribution/sorting/ingestion summaries       |

## CI

`.github/workflows/ci.yml` runs on pushes to `main` and pull requests:

1. **Validate JavaScript workspace:** checkout, pnpm 12, Node from `.nvmrc`,
   frozen install, `pnpm verify`.
2. **Validate contract workspace:** Rust 1.99.1, fmt, clippy, cargo test,
   Stellar CLI 30.1.0, `stellar contract build`.
3. **Scan for secrets:** gitleaks 8.30.1 over full Git history.

Actions are pinned to commit SHAs with `contents: read`. Guest CI runs on GitHub
are recorded in `docs/plans/initial-product-slice-plan.md` and
`docs/plans/production-release-plan.md`; never claim a CI run passed without
checking it. Live production verification (HTTPS API, Vercel console, real
testnet CAP-84 transfers, browser flows) is also recorded in the production
release plan.
