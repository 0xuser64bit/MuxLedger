# Debugging

Start with structured logs, health/readiness probes, and safe error codes. Never
paste secrets, `.env` contents, tokens, private keys, raw RPC payloads, or
sensitive customer data into issues, chat, logs, or test fixtures. Redact before
sharing.

## API logs and request IDs

- Pino JSON logs include `service`, `env`, `time`, `level`, `msg`.
- Each request gets a generated UUID `requestId`, returned in `x-request-id` and
  error envelopes. Use it to correlate request/error logs.
- Increase verbosity with `LOG_LEVEL=debug` in `apps/api/.env` or environment.
- Key events: `server.started`, `server.stopping`, `server.stopped`,
  `request.failed`, `request.unhandled_error`, `readiness.failed`,
  `unauthorized`.
- Auth failures log only `{code:'unauthorized'}`/the normal request line; the
  token and `Authorization` header are never logged. Logger redaction covers
  common credential fields, but callers must not log raw untrusted payloads.
- Expected `AppError` failures return safe status/code/message and request ID.
  Unknown errors return generic 500 `internal_error`; details are server-side
  only.

## Product API error codes

| Code                                     | HTTP      | Meaning / action                                                                                                                                                     |
| ---------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unauthorized`                           | 401       | Missing/malformed/wrong bearer token; check `API_ACCESS_TOKEN` and restart.                                                                                          |
| `validation_error`                       | 400       | Body/param failed Zod/YAML/domain validation; raw values are not echoed. Check field formats (`amountMinor` canonical positive i128 string, UUIDs, length bounds).   |
| `customer_not_found` / `customer_exists` | 404 / 409 | Unknown customer UUID / duplicate `externalRef`.                                                                                                                     |
| `invoice_not_found` / `invoice_exists`   | 404 / 409 | Unknown invoice UUID / duplicate invoice `reference`.                                                                                                                |
| `destination_not_found`                  | 404       | Unknown destination UUID.                                                                                                                                            |
| `customer_invoice_mismatch`              | 409       | Supplied customer differs from invoice owner.                                                                                                                        |
| `destination_allocation_failed`          | 500       | Muxed ID generator collided 5 times (against destinations or already-ingested payments) or returned invalid ID; inspect RNG/injected generator and existing records. |
| `not_found`                              | 404       | Unknown route/global not-found envelope.                                                                                                                             |
| `internal_error`                         | 500       | Unexpected server-side failure; correlate request ID with logs.                                                                                                      |

A 401 on any `/v1/*` endpoint (including unknown `/v1/...`? unknown routes
return 404) usually means missing `Authorization: Bearer <token>`; confirm
`apps/api/.env` is in the process cwd (`apps/api`) or exported in the shell.

## Health and readiness

```bash
curl -i http://127.0.0.1:3001/health
curl -i http://127.0.0.1:3001/ready
```

- `/health` → `200 {"status":"ok","service":"muxledger-api"}`; server process is
  listening.
- `/ready` → `200 {"status":"ready","checks":{"database":"ok"}}` after SQLite
  `SELECT 1`; `503 {"status":"not_ready","checks":{"database":"error"}}` if the
  DB check throws. Real error is logged as `readiness.failed` server-side.
- Readiness checks connectivity only, not schema. Run `pnpm db:migrate` before
  product operations on a fresh DB. Migrations never auto-run at boot.

## Environment configuration failures

`pnpm env:check` validates the shared API/worker/CLI environment without opening
resources. Errors list variable names, allowed enum values, and issue codes;
raw values are never echoed.

- Missing required variables: `API_ACCESS_TOKEN`, `STELLAR_CONTRACT_ID`,
  `STELLAR_ASSET_CONTRACT_ID`.
- Production rejects the example token and example contracts from
  `.env.example`; replace them with real non-placeholder values.
- `STELLAR_RPC_URL`: only HTTPS or loopback HTTP; no embedded credentials.
- Contract IDs must be SDK-valid `C...` addresses, not `G...`/`M...`/`W...`.
- `INGESTION_ENABLED` is exact `true`/`false`; polling interval 1000–300000ms;
  confirmation lag 0–100; start ledger 0–4294967295.
- `.env` file not loaded: API/worker/migration CLI load `apps/api/.env` relative
  to process cwd; root scripts set cwd to `apps/api`. Existing exported shell
  variables override `.env`.

## Worker and ingestion debugging

Worker logs:

- `worker.started`; then either `worker.ingestion_enabled` (with poll interval)
  or `worker.ingestion_disabled`.
- `worker.stopping` → `worker.stopped` on SIGINT/SIGTERM; stop is idempotent,
  aborts between RPC requests, waits for in-flight poll, closes SQLite.
- When enabled: `ingestion.poll_started`, `ingestion.poll_completed` (counts
  inserted/duplicates/ignored/unmatched), `ingestion.event_ignored` (debug;
  failed-transaction warning), `ingestion.event_ingested`,
  `ingestion.event_duplicate` (debug), `ingestion.poll_failed`,
  `ingestion.retention_gap`, `ingestion.cursor_initialized`.

Common issues:

| Symptom                                   | Diagnosis / action                                                                                                                                                                                        |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `worker.ingestion_disabled`               | `INGESTION_ENABLED` is false/unset. Enable only with real contract/SAC/RPC config.                                                                                                                        |
| Polls remain idle                         | Expected until `latestLedger - INGESTION_CONFIRMATION_LAG >= nextLedger`. New cursor initializes at current `latestLedger` (or explicit start).                                                           |
| `INGESTION_START_LEDGER_OUT_OF_RETENTION` | Explicit start must lie within the RPC's current `[oldestLedger, latestLedger]`. Choose a retained ledger or omit to start at latest.                                                                     |
| `INGESTION_RETENTION_GAP`                 | Stored cursor is older than RPC `oldestLedger`. Fail-closed by design; do not delete/advance cursor blindly. Use an RPC/archive that still serves the range and a planned backfill (not yet implemented). |
| `INGESTION_TRANSACTION_UNVERIFIED`        | `getTransaction` returned `NOT_FOUND` or RPC failed. Cursor did not advance; retry. If persistent, verify RPC network/URL and retention.                                                                  |
| `INGESTION_TRANSACTION_MISMATCH`          | Transaction hash/ledger did not match event; treated as untrusted/inconsistent. Cursor did not advance; investigate RPC/provider.                                                                         |
| `INVALID_SAC_EVENT` (`SacEventError`)     | Matching event had malformed topics/data. Fail-closed; inspect event details server-side (do not paste raw payloads publicly) and fix provider/protocol issue.                                            |
| `FAILED` transaction event                | Ignored and counted; cursor advances; nothing stored.                                                                                                                                                     |
| Cursor not advancing after failure        | Correct for any verification/RPC/malformed error. Once fixed, retry replays range; already-inserted event IDs are no-ops.                                                                                 |
| `ingestion.poll_failed` every interval    | Check `err.code`/operation in log; RPC URL/auth, retention, transaction verification, or malformed event.                                                                                                 |
| Unexpected restart duplicates             | Event IDs are unique in DB; replay is safe. Verify `chain_payments` rows and `ingestion_cursors`; never manually clear records.                                                                           |

SQLite checks (use a disposable/debug copy when possible; avoid writes against
production while running):

```bash
sqlite3 apps/api/data/muxledger.db \
  "select stream_key, next_ledger, updated_at, last_polled_at, last_poll_status, last_poll_error_code, latest_ledger, oldest_ledger from ingestion_cursors;
   select count(*), min(ledger), max(ledger) from chain_payments;
   select event_id, ledger, tx_hash from chain_payments order by ledger desc limit 5;"
```

RPC boundaries: `getEvents` uses an asset-contract filter and limit 100; range
mode first (`startLedger`, `endLedger=toLedger+1`), then opaque cursor pages
until events exceed the safe upper bound or a page is short. Repeated/missing
cursors or exceeding the page guard fail closed. Event id is the official RPC
unique ID and DB primary key.

## Reconciliation queries

- `GET /v1/invoices/:id` / `/v1/invoices`: if paid total is wrong, inspect
  `chain_payments` joined through `destinations.invoice_id`. Only payments with
  a destination linked to that invoice count. Customer-only destinations and
  unmatched payments are listed by `GET /v1/payments` but excluded.
- Status thresholds: paid `0` → `unpaid`; `0 < paid < expected` → `partial`;
  equal → `paid`; greater → `overpaid`; outstanding is clamped at `0`.
- Amounts are exact canonical decimal strings; sums use `bigint`. Never patch
  totals with floating point or JS `number`.

## Destination issuance debugging

- Missing both `customerId` and `invoiceId` → 400. Invoice-only request derives
  customer from invoice; supplying a different customer → 409
  `customer_invoice_mismatch`.
- Collisions retry 5 times across destinations and already-ingested payments.
  `destination_allocation_failed` means retries exhausted; check injected
  generator in tests or CSPRNG behavior.
- Address is formatted by SDK `encodeMuxedContractAddress`; never hand-parse or
  mutate a destination row. Destinations are immutable and no delete/update API
  exists.

## Operator console shows configuration or data errors

The console (ADR 0010) redirects unauthenticated requests to `/login`, validates
server-side env at request time, and maps API errors to safe copy (never raw
bodies or tokens).

1. **"Operator access needs configuration"** on `/login`: set server-side
   `API_ACCESS_TOKEN`, `DASHBOARD_PASSWORD`, and `SESSION_SECRET` (plus
   `API_BASE_URL`). Production also rejects example secrets and non-loopback
   `http://` API URLs; errors list variable names only. Restart or redeploy.
2. **Wrong password / throttled**: expected errors are inline. Failed attempts
   are throttled per server instance by hashed client IP (8/10 min). Wait for
   the retry window or restart the instance; never log or paste the password.
3. **Stuck at login / session lost**: verify the cookie `muxledger_session` is
   present with `HttpOnly`, `SameSite=Lax`, and `Secure` in production.
   Rotating `SESSION_SECRET` intentionally invalidates every session.
4. **Console shows an API error panel**: check server-side `API_BASE_URL` and
   that `API_ACCESS_TOKEN` matches the API. From the web server/Vercel, confirm
   `curl -fsS $API_BASE_URL/health` and `/ready`. `unauthorized` copy on pages
   usually means token mismatch or rotation on one side only. Unknown routes and
   unknown IDs render the not-found views.
5. **Browser token leak check**: rendered HTML, JS bundles, and cookies must
   contain only the session cookie, never `API_ACCESS_TOKEN`,
   `DASHBOARD_PASSWORD`, or `SESSION_SECRET`. This is verified by tests and
   Playwright checks.

## Ingestion telemetry and production operations

- `GET /v1/status` (authenticated) and `/network` read the cursor row plus
  configured scope; they never call RPC. Status labels:
  - `Ingestion disabled` when `INGESTION_ENABLED=false`;
  - `Awaiting worker report` when no cursor row exists (worker not started or
    initial health poll failed before cursor creation);
  - `Ingestion halted on error` when `last_poll_status='failed'` (inspect
    `last_poll_error_code` and worker logs; cursor did not advance);
  - `Worker may be offline` when `last_polled_at` is older than
    `max(3 × INGESTION_POLL_INTERVAL_MS, 15s)`;
  - `Listening on testnet` when telemetry is fresh and the last poll was
    `processed` or `idle`.
- Stored error codes are stable (`STELLAR_RPC_ERROR`, `INVALID_SAC_EVENT`,
  `INGESTION_RETENTION_GAP`, etc.) and never contain raw messages or payloads.
- If the console reports stale or failed ingestion, check
  `docker compose -f docker-compose.deploy.yml ps` and
  `docker compose -f docker-compose.deploy.yml logs -f --tail=100 api worker`
  on the VM; confirm `/ready` and the worker's `ingestion.*` log lines.

## Deployment and backups

- Production topology and commands: `docs/development/deployment.md`.
- Backups: `pnpm db:backup ./path.db` (local) or
  `docker compose -f docker-compose.deploy.yml run --rm api node dist/db/backup-cli.js /app/data/backups/<file>.db`
  (VM). The CLI rejects missing destinations, same-path overwrites, and
  in-memory DBs. Backups contain customer/payment data; keep them off Git and
  copy them off-host.
- `pnpm --filter @muxledger/web build` does not require a running API.
- Never run migrations automatically at startup; after deploying new code run
  the migration CLI explicitly before starting/restarting services.

## Database and migrations

- Default DB `apps/api/data/muxledger.db`; use `DATABASE_PATH=/tmp/...` for
  disposable debugging. Never point tests at developer data.
- Apply explicitly: `pnpm db:migrate`. Check consistency:
  `pnpm --filter @muxledger/api exec drizzle-kit check`.
- Generated SQL/metadata live under `apps/api/drizzle/`; never edit applied
  migrations or delete `__drizzle_migrations`. Follow
  `.claude/skills/database-migration/SKILL.md`.
- SQLite uses WAL for files (`-wal`/`-shm` sidecars), foreign keys, 5000ms busy
  timeout. Ensure no process holds a file before removing a disposable DB.

## Contracts and toolchain

- Use root `pnpm contracts:*` or run inside `contracts/` so
  `rust-toolchain.toml` selects Rust 1.99.1 + `wasm32v1-none`.
- `can't find crate for core`: `cd contracts && rustup target add wasm32v1-none`.
- Build deployable Wasm only with `stellar contract build` (CLI 30.x required
  by soroban-sdk 30). Output under
  `contracts/target/wasm32v1-none/release/muxledger_contract.wasm`.
- CLI `.env` parent-resolution warning is benign tool configuration noise.
- `cargo test` regenerates deterministic `test_snapshots/`; review changes.

## JavaScript tooling / AI context

- Frozen lockfile failures: use pnpm 12.18.0 from `packageManager`; update
  dependencies deliberately and commit lockfile. Only `esbuild` and
  `better-sqlite3` install scripts are allowlisted.
- `next-env.d.ts`/`.next` are generated/gitignored; `pnpm typecheck` works on a
  clean clone before next build. Remove `.next` to reset.
- Formatting: `pnpm format`; build outputs/snapshots/lockfiles ignored.
- Secret scan locally: gitleaks 8.30.1
  `gitleaks dir . --config .gitleaks.toml --redact --verbose`; generated build
  outputs/lockfiles allowlisted; CI scans full history.
- `pnpm check:context` catches missing context files, broken local Markdown
  links, malformed rule/agent/skill frontmatter, non-read-only agents, oversized
  CLAUDE.md, invalid plugin/MCP settings.
