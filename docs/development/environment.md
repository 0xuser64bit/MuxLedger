# Environment Variables

Configuration is separated by process and validated once at startup. Invalid
configuration fails fast with a sanitized message (variable names, allowed
enum values, and issue codes only; raw input is never echoed). Unknown
variables are ignored.

## Loading precedence

1. Explicit process environment (shell, CI, process manager) — highest.
2. Local `.env` file loaded when present:
   - API/worker/migration CLI: `apps/api/.env` (resolved from process working
     directory, which pnpm sets to `apps/api`).
   - Web server: `apps/web/.env.local` (standard Next.js loading).
3. Schema defaults.

Root `.env.example` documents API/worker variables; `apps/web/.env.example`
documents the web variable. Never commit `.env`, `.env.local`, or other real
environment files. `.env.example` contains only valid local-development
placeholders and is explicitly rejected by production startup.

## API, worker, and migration CLI variables (`apps/api`)

Validated in `apps/api/src/config/env.ts`. The HTTP server, worker, and migration
CLI share this configuration object. Run `pnpm env:check` to validate locally
without opening resources.

| Variable                     | Required | Default                               | Allowed values / notes                                                                                                                                                                       |
| ---------------------------- | -------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                   | No       | `development`                         | `development`, `test`, `production`. Production rejects example placeholder token/contracts below.                                                                                           |
| `HOST`                       | No       | `127.0.0.1`                           | Non-empty trimmed string, max 255 chars.                                                                                                                                                     |
| `PORT`                       | No       | `3001`                                | Integer `1..65535` (HTTP API only).                                                                                                                                                          |
| `LOG_LEVEL`                  | No       | `info`                                | Pino level: `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`.                                                                                                                    |
| `DATABASE_PATH`              | No       | `./data/muxledger.db`                 | Non-empty trimmed string, max 1024, no NUL byte; `:memory:` accepted. Parent directory created automatically. Relative paths resolve from process cwd (`apps/api` under pnpm scripts).       |
| `API_ACCESS_TOKEN`           | **Yes**  | —                                     | 32–512 non-whitespace characters. Shared bearer token for `/v1/*`; sent as `Authorization: Bearer <token>`. Secret. Example placeholder rejected in production.                              |
| `STELLAR_NETWORK`            | No       | `testnet`                             | Only literal `testnet`; mainnet is intentionally not configurable.                                                                                                                           |
| `STELLAR_RPC_URL`            | No       | `https://soroban-testnet.stellar.org` | HTTPS URL or HTTP only on loopback (`localhost`, `127.0.0.1`, `::1`). Embedded credentials (`user:pass@`) rejected.                                                                          |
| `STELLAR_CONTRACT_ID`        | **Yes**  | —                                     | SDK-valid contract address (`C...`) of the pooled contract that receives the supported asset and appears as the SAC event `to`. Example placeholder rejected in production.                  |
| `STELLAR_ASSET_CONTRACT_ID`  | **Yes**  | —                                     | SDK-valid contract address (`C...`) of the SAC that emits events being ingested. Example placeholder rejected in production.                                                                 |
| `INGESTION_ENABLED`          | No       | `false`                               | Exact `true` or `false`. Worker skips all RPC polling unless `true`. Keep disabled with placeholder contracts.                                                                               |
| `INGESTION_POLL_INTERVAL_MS` | No       | `5000`                                | Integer `1000..300000`. Worker poll cadence when enabled.                                                                                                                                    |
| `INGESTION_CONFIRMATION_LAG` | No       | `1`                                   | Integer `0..100`. Worker only scans up to `latestLedger - lag`.                                                                                                                              |
| `INGESTION_START_LEDGER`     | No       | unset                                 | Optional unsigned 32-bit ledger (`0..4294967295`) used only when no cursor exists for the worker stream. Must be within the RPC retained range at startup; empty string is treated as unset. |

Example local development file (`apps/api/.env`, copied from root `.env.example`):

```dotenv
NODE_ENV=development
HOST=127.0.0.1
PORT=3001
LOG_LEVEL=info
DATABASE_PATH=./data/muxledger.db
API_ACCESS_TOKEN=local-dev-token-change-me-0123456789abcdef
STELLAR_NETWORK=testnet
STELLAR_RPC_URL=https://soroban-testnet.stellar.org
STELLAR_CONTRACT_ID=CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4
STELLAR_ASSET_CONTRACT_ID=CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526
INGESTION_ENABLED=false
INGESTION_POLL_INTERVAL_MS=5000
INGESTION_CONFIRMATION_LAG=1
```

The contract/asset placeholders above are syntactically valid test fixtures,
not a real deployed MuxLedger contract pair. Replace both with the testnet
contract/SAC you intend to operate, and disable ingestion until they are real.

## Web server variables (`apps/web`)

Validated in `apps/web/src/config/env.ts` (ADR 0010). All values are
server-only; never use `NEXT_PUBLIC_*` for tokens, passwords, signing keys, or
private API URLs.

| Variable             | Required | Default                 | Allowed values / notes                                                                                                              |
| -------------------- | -------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`           | No       | `development`           | `development`, `test`, or `production`. Next/Vercel sets this automatically.                                                        |
| `API_BASE_URL`       | No       | `http://127.0.0.1:3001` | Absolute `http://` or `https://` URL. Production requires HTTPS unless the host is loopback.                                        |
| `API_ACCESS_TOKEN`   | **Yes**  | —                       | 32–512 non-whitespace characters; must match the API bearer token. Server-only.                                                     |
| `DASHBOARD_PASSWORD` | **Yes**  | —                       | 12–256 characters, no newlines. Operator sign-in password.                                                                          |
| `SESSION_SECRET`     | **Yes**  | —                       | 32–512 non-whitespace characters. HMAC-SHA256 key for session tokens; rotating invalidates sessions.                                |
| `ASSET_CODE`         | No       | unset                   | Optional display-only asset code (`[A-Za-z0-9]{1,12}`, normalized uppercase). Must be paired with `ASSET_DECIMALS`.                 |
| `ASSET_DECIMALS`     | No       | unset                   | Optional display-only decimals (`0..18`). Must be paired with `ASSET_CODE`. Without metadata, amounts render as grouped base units. |

`apps/web/.env.example`:

```dotenv
API_BASE_URL=http://127.0.0.1:3001
API_ACCESS_TOKEN=local-dev-token-change-me-0123456789abcdef
DASHBOARD_PASSWORD=local-operator-password-change-me
SESSION_SECRET=local-session-secret-change-me-0123456789abcdef
ASSET_CODE=XLM
ASSET_DECIMALS=7
```

Production rejects the example web secrets (`API_ACCESS_TOKEN`,
`DASHBOARD_PASSWORD`, `SESSION_SECRET`) and any non-loopback `http://`
`API_BASE_URL`. The browser never sees these variables: it receives only the
`muxledger_session` cookie (`HttpOnly`, `SameSite=Lax`, `Secure` in production,
12-hour expiry). Local dev sign-in uses the example password above; replace all
secrets for shared/production deployments. Full deployment values and commands
are in [Deployment](deployment.md).

## Secrets and safety rules

- `API_ACCESS_TOKEN` grants full access to the single-tenant product API. Use a
  unique random secret (for example 32+ random bytes encoded), inject it via
  environment/secret manager, and never put it in Git, logs, issue reports,
  prompts, tests, screenshots, or browser code.
- API logs redact common credential fields, but handlers must still never log
  the `Authorization` header, token, raw RPC payloads, or signing material.
- Auth comparison hashes values with SHA-256 and uses `timingSafeEqual`; missing
  and invalid credentials both return 401 `unauthorized` with
  `WWW-Authenticate: Bearer`.
- Production rejects the example token and both example contract addresses so
  defaults cannot silently reach production.
- No custody/signing keys exist. Do not add private keys or wallet secrets to
  MuxLedger configuration; payment submission belongs to payers' wallets/tools.
- RPC URLs with embedded credentials are rejected. Claude Code's project
  settings also deny reading common local secret files as a best-effort
  guardrail; they are not an OS sandbox.
- Future credentials require a new ADR and redaction/rotation design.

## Worker ingestion behavior tied to env

With `INGESTION_ENABLED=true`, the worker creates the RPC client and
`IngestionService` using `STELLAR_RPC_URL`, `STELLAR_CONTRACT_ID`,
`STELLAR_ASSET_CONTRACT_ID`, confirmation lag, optional start ledger, and poll
interval. It initializes its cursor at the current `latestLedger` if unset and
no start ledger is configured; payments in earlier ledgers are not backfilled
automatically. A cursor that falls behind the RPC retention window fails closed
(`INGESTION_RETENTION_GAP`) rather than skipping ledgers. The worker never
auto-runs migrations; run `pnpm db:migrate` before starting it.

Each poll updates cursor telemetry (`last_polled_at`, `last_poll_status` of
`idle`/`processed`/`failed`, `last_poll_error_code`, `latest_ledger`,
`oldest_ledger`). `/v1/status` and the console `/network` page read these
fields; the API never calls RPC itself. Telemetry stores stable codes only and
never raw error messages or payloads. If the worker stops reporting before
every stream has a cursor row, the console shows "Awaiting worker report"
rather than claiming ingestion is healthy.

## SQLite online backups

`pnpm db:backup ./data/backup.db` runs `apps/api/src/db/backup-cli.ts` using
the validated API env and better-sqlite3's online backup API. It refuses
in-memory databases, missing destinations, and a destination equal to
`DATABASE_PATH`. In Docker, run:

```bash
docker compose -f docker-compose.deploy.yml run --rm api \
  node dist/db/backup-cli.js /app/data/backups/muxledger-$(date -u +%Y%m%dT%H%M%SZ).db
```

Backups contain customer and payment data; keep them off Git and copy them
off-host. There is no scheduled backup service in the repository.
