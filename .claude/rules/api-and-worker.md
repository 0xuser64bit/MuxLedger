---
paths:
  - 'apps/api/src/**'
  - 'apps/api/test/**'
  - 'apps/api/*.config.ts'
---

# API and Worker Rules

- Configuration is loaded and validated once at process startup with Zod in
  `src/config/env.ts`. Modules receive typed config/dependencies; do not read
  `process.env` directly, and never print secret values in validation errors.
- Build the Fastify app through an exported `buildApp` factory so tests use
  `app.inject()` without opening a port. Keep `src/server.ts` limited to
  composition, listening, and graceful shutdown (`SIGINT`/`SIGTERM`).
- Route handlers stay thin: validate/parse input, call a service, return a
  typed result. Operator console lists use the bearer-protected `/v1/operator/*`
  paginated read views (server-side literal search, filters, joins, exact
  totals); keep the existing resource endpoints and response shapes compatible. Business rules belong in domain/application modules, not in
  route callbacks. Do not add product routes during foundation work.
- Use the centralized error model. Expected failures throw `AppError` with a
  stable code and safe public message. Unknown errors return HTTP 500 with
  `{ error: { code: "internal_error", message: "An unexpected error occurred",
requestId } }`; log the underlying cause server-side only. Keep 404 responses
  in the same envelope with code `not_found`.
- Use the injected structured logger (`request.log` / `app.log`), never
  `console.*`. Log JSON fields rather than string concatenation. Never log
  tokens, cookies, passwords, authorization headers, private keys, or raw
  untrusted input.
- Ingestion telemetry stores only stable error codes and ledger counters; never
  persist raw RPC messages/payloads. Only the worker writes cursor/telemetry
  fields; `/v1/status` is read-only and never calls RPC.
- Keep `/v1` responses JSON envelopes with `cache-control: no-store` and the
  configured security headers; request bodies stay capped (64 KiB). New routes
  stay inside the bearer-protected `/v1` plugin except `/health` and `/ready`.
- The worker is a separate process entry point. It may share domain and
  persistence code with the API but must never import Fastify route modules or
  expose HTTP endpoints. Its `stop()` lifecycle must be idempotent, and startup
  must fail fast on invalid configuration. No polling or background jobs belong
  in the foundation.
- Database connections are created through `src/db/client.ts`; health/readiness
  checks use the injected database client. Never auto-apply migrations on boot.
- Tests cover success, invalid input, failure mapping, and redaction-sensitive
  behavior with deterministic configuration; no test may depend on a running
  external service or real network.
