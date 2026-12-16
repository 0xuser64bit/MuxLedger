# Debugging

Start with structured logs and the health endpoints. Do not paste secrets,
`.env` contents, private keys, or sensitive customer data into issues, chat,
logs, or test fixtures. If you must inspect untrusted input, do it locally and
redact before sharing.

## API logs and request IDs

- Logs are Pino JSON with `service`, `env`, `time`, `level`, and `msg`.
- Every request gets a generated UUID `requestId`, returned in the
  `x-request-id` response header and included in error envelopes. Use it to
  correlate incoming/response logs and error events.
- Raise verbosity with `LOG_LEVEL=debug pnpm dev:api` (or set it in
  `apps/api/.env`). Use `LOG_LEVEL=silent` only in tests/quiet scripts.
- `server.started`, `server.stopping`, `server.stopped`, `request.failed`,
  `readiness.failed`, and `request.unhandled_error` are key lifecycle/error
  events. Expected `AppError` failures log a warning with code/status; unknown
  failures log server-side with the error object and return only a generic
  `internal_error` envelope with the request ID.
- Logger redacts common credential fields (`authorization`, `cookie`,
  `password`, `token`, `secret`, `privateKey`, `seed`, `mnemonic`) at top
  level, in headers, and nested. Do not rely on redaction for arbitrary keys;
  never log raw payloads or signing material.

## Health and readiness

```bash
curl -i http://127.0.0.1:3001/health
curl -i http://127.0.0.1:3001/ready
```

- `/health` → `200 {"status":"ok","service":"muxledger-api"}`. If this fails,
  the process is not listening or a proxy/port is wrong.
- `/ready` → `200 {"status":"ready","checks":{"database":"ok"}}` when SQLite
  answers `SELECT 1`; `503 {"status":"not_ready","checks":{"database":"error"}}`
  when it does not. The real error is logged as `readiness.failed` server-side.
- A 503 often means `DATABASE_PATH` points to an unwritable location or the
  database handle was closed. Check recent logs and file permissions. Run
  `pnpm db:migrate` if schema objects are missing for product work; readiness
  itself checks connectivity only.

## Environment validation failures

`pnpm env:check` validates the API environment without starting a server.
Errors list variable names, allowed values, and issue codes only—they never
echo raw values.

- `must be one of [...]` → enum variable (`NODE_ENV`, `LOG_LEVEL`).
- `PORT: is invalid` / `below the minimum` / `exceeds the maximum` → use an
  integer string 1–65535.
- `HOST: is below the minimum` → empty/whitespace host.
- `DATABASE_PATH` invalid → empty, over 1024 chars, or contains a NUL byte.
- `.env` not being picked up: the API loads `apps/api/.env` relative to the
  process working directory. Root scripts set that directory to `apps/api`.
  Existing shell variables override `.env` values.

## Dashboard shows Unavailable

The Next.js page is dynamically rendered and probes
`{API_BASE_URL}/health` with a 1.5-second timeout and `no-store`. It never
exposes raw errors or response bodies.

1. Confirm the API is running and `curl http://127.0.0.1:3001/health` works.
2. Check the web server's `API_BASE_URL` (default
   `http://127.0.0.1:3001`). If running the web app in a container, `localhost`
   points at the web container, not the API container—use a service hostname.
3. A valid but wrong URL returns "invalid response" copy; connection failures
   show "could not be reached"; slow responses show timeout copy.
4. `pnpm --filter @muxledger/web build` does not require a running API. If the
   page shows a configuration message, `API_BASE_URL` failed URL validation on
   the web server.

## Database and migrations

- Local database default: `apps/api/data/muxledger.db` (gitignored). Use
  `DATABASE_PATH=/tmp/...` for disposable debugging databases.
- Apply migrations explicitly: `pnpm db:migrate`. The server/worker never do.
- `database.migrations_started` and `database.migrations_applied` log the
  migrations folder. Re-running migrations is safe; Drizzle records applied
  migrations in `__drizzle_migrations`.
- Generated migration SQL lives in `apps/api/drizzle/` with journal/snapshot
  metadata. Follow `.claude/skills/database-migration/SKILL.md`; never edit an
  applied migration. `pnpm --filter @muxledger/api exec drizzle-kit check`
  verifies migration consistency.
- Be careful with SQLite sidecar files (`-wal`, `-shm`); ensure no server/worker
  holds a file open before deleting a disposable database. The database client
  enables WAL for files, `foreign_keys = ON`, and a 5000 ms busy timeout.

## Worker and shutdown behavior

- `pnpm dev:worker` / `pnpm start:worker` must stay alive after logging
  `worker.started`. The entry point holds an idle keepalive interval so the
  Node event loop stays alive; signals clear it, call the runtime's idempotent
  `stop()`, close the database, log `worker.stopped`, and exit cleanly.
- `SIGINT`/`SIGTERM` should produce `worker.stopping`/`worker.stopped` (and
  `server.stopping`/`server.stopped` for the API). Duplicate signals are
  ignored once shutdown starts.
- If the worker exits immediately or lacks final log lines, verify the
  process-entry test (`pnpm --filter @muxledger/api test -- test/worker-main.test.ts`).
  Logging defaults to synchronous stdout writes so final shutdown lines are not
  lost on exit.
- The worker intentionally runs no polling, ingestion, or background jobs in
  the foundation; seeing only start/stop logs is expected.

## Contracts and toolchain

- Run commands from `contracts/` or via root scripts (`pnpm contracts:*`); this
  ensures `rust-toolchain.toml` selects Rust 1.99.1 and its `wasm32v1-none`
  target.
- `can't find crate for core`: run `cd contracts && rustup target add
wasm32v1-none` (or let `rustup show` install the pinned toolchain targets).
- Build the deployable artifact only with `stellar contract build`. With
  `soroban-sdk` 30, direct `cargo build --target wasm32v1-none` is unsupported
  and `stellar-cli` must be 30.x. Output:
  `contracts/target/wasm32v1-none/release/muxledger_contract.wasm`.
- `stellar` warnings about `.env` parent resolution are CLI configuration
  noise and do not affect the build.
- `cargo test` regenerates deterministic `test_snapshots/` files for the SDK
  test environment; they are committed and excluded from Prettier. Review
  unexpected snapshot changes.

## JavaScript tooling issues

- **Frozen lockfile install fails:** use pnpm 12.18.0 (from
  `packageManager`), update manifests deliberately with `pnpm install`, and
  commit the resulting `pnpm-lock.yaml`. Do not bypass frozen installs in CI.
- **pnpm ignores a build script:** only `esbuild` and `better-sqlite3` are
  allowlisted in `pnpm-workspace.yaml`; review and add any new native/tooling
  dependency explicitly.
- **Next.js build/typecheck:** `next-env.d.ts` and `.next/` are generated and
  gitignored. `pnpm typecheck` works on a clean clone before any build; if the
  Next build acts oddly, remove apps/web/.next and rebuild.
- **Formatting:** `pnpm format` rewrites files with Prettier; generated outputs
  (`.next`, `dist`, `target`, test snapshots, lockfiles) are ignored.
- **Secret scan locally:** install gitleaks 8.30.1 and run
  `gitleaks dir . --config .gitleaks.toml --redact --verbose`. Generated build
  output and lockfiles are allowlisted because they contain framework caches
  and integrity hashes, not application credentials. CI also scans full Git
  history.
- **AI context validator:** `pnpm check:context` reports missing files, broken
  local Markdown links, malformed rule/agent/skill frontmatter, non-read-only
  agent tools, oversized `CLAUDE.md`, and invalid plugin/MCP settings. Fix
  errors before committing.
