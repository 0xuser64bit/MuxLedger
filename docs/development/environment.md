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

Validated in `apps/web/src/config/env.ts`.

| Variable       | Required | Default                 | Allowed values / notes                                                                     |
| -------------- | -------- | ----------------------- | ------------------------------------------------------------------------------------------ |
| `API_BASE_URL` | No       | `http://127.0.0.1:3001` | Absolute `http://` or `https://` URL. Server-side use only for the public `/health` probe. |

`apps/web/.env.example`:

```dotenv
API_BASE_URL=http://127.0.0.1:3001
```

The dashboard has no product workflows and does not need `API_ACCESS_TOKEN`. If
a future server-rendered dashboard calls `/v1`, its token must be a separate
server-only variable and never `NEXT_PUBLIC_*`.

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
