# Environment Variables

Configuration is separated by process and validated at startup. Invalid
configuration fails fast with a sanitized message (variable names, allowed
values, and issue codes only; raw input is never echoed). Unknown variables are
ignored.

## Loading precedence

1. Explicit process environment (shell, CI, process manager) — highest.
2. Local `.env` file loaded when present:
   - API/worker/migration CLI: `apps/api/.env` (resolved from the process
     working directory, which pnpm sets to `apps/api`).
   - Web server: `apps/web/.env.local` (standard Next.js loading).
3. Schema defaults.

`.env.example` at the root documents the API variables; `apps/web/.env.example`
documents the web variable. Never commit `.env`, `.env.local`, or other real
environment files. Existing environment values are not overridden by `.env`
files.

## API variables (`apps/api`)

Defined and validated in `apps/api/src/config/env.ts`. Run `pnpm env:check` to
validate the current environment without starting a server.

| Variable        | Required | Default               | Allowed values                                                     | Notes                                                                                                                                     |
| --------------- | -------- | --------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`      | No       | `development`         | `development`, `test`, `production`                                | Logged as `env` metadata; do not use as a secrets switch                                                                                  |
| `HOST`          | No       | `127.0.0.1`           | Non-empty string, max 255 chars                                    | Use `0.0.0.0` inside containers if needed                                                                                                 |
| `PORT`          | No       | `3001`                | Integer `1`–`65535`                                                | API HTTP port                                                                                                                             |
| `LOG_LEVEL`     | No       | `info`                | `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`       | Pino structured JSON log level                                                                                                            |
| `DATABASE_PATH` | No       | `./data/muxledger.db` | Non-empty string, max 1024 chars, no NUL byte; `:memory:` accepted | Relative paths resolve from the API process directory (`apps/api` when using root scripts). Parent directories are created automatically. |

Example minimal development file (`apps/api/.env`):

```dotenv
NODE_ENV=development
HOST=127.0.0.1
PORT=3001
LOG_LEVEL=info
DATABASE_PATH=./data/muxledger.db
```

The API and worker do not run migrations automatically. Pointing
`DATABASE_PATH` at a fresh file requires `pnpm db:migrate` before `/ready` is
meaningful for schema-dependent work (readiness itself checks connectivity with
`SELECT 1`).

## Web server variables (`apps/web`)

Validated in `apps/web/src/config/env.ts`.

| Variable       | Required | Default                 | Allowed values                       | Notes                                                                      |
| -------------- | -------- | ----------------------- | ------------------------------------ | -------------------------------------------------------------------------- |
| `API_BASE_URL` | No       | `http://127.0.0.1:3001` | Absolute `http://` or `https://` URL | Server-side base URL for the `/health` probe; no trailing path assumptions |

`apps/web/.env.example`:

```dotenv
API_BASE_URL=http://127.0.0.1:3001
```

The dashboard is rendered dynamically and probes `GET {API_BASE_URL}/health`
with a 1.5-second timeout and `cache: 'no-store'`. Builds do not require the API
to be running.

## Secrets and client exposure

- No secrets are required by the foundation. When future features need
  credentials, keep them in gitignored local env files or a deployment secret
  manager, never in `.env.example`, docs, fixtures, logs, or source.
- Only variables explicitly intended for the browser may use the
  `NEXT_PUBLIC_` prefix. Never prefix secrets, server URLs, database paths, or
  signing material with `NEXT_PUBLIC_`.
- The web app validates server-side configuration; browser code must not
  receive `DATABASE_PATH`, Stellar signing material, or server-only tokens.
- Logger redaction covers known credential field names, but callers must not
  log raw untrusted payloads or credentials under arbitrary keys.
- Claude Code project settings deny reads of local `.env`/key files as a
  best-effort guardrail. They are not a substitute for real secret management.

## Future variables (not yet defined)

Stellar RPC URLs, contract/asset identifiers, and any signer configuration will
be added only when their product feature and ADR are implemented. Initial
product scope is Stellar testnet, one contract, one asset; do not pre-create
production/mainnet variables or credentials.
