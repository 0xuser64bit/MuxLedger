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
  typed result. Business rules belong in domain/application modules, not in
  route callbacks. Do not add product routes during foundation work.
- Use the centralized error model. Expected failures throw `AppError` with a
  stable code and safe public message. Unknown errors return HTTP 500 with
  `{ error: { code: "internal_error", message: "An unexpected error occurred",
requestId } }`; log the underlying cause server-side only. Keep 404 responses
  in the same envelope with code `not_found`.
- Use the injected structured logger (`request.log` / `app.log`), never
  `console.*`. Log JSON fields rather than string concatenation. Never log
  tokens, cookies, authorization headers, private keys, or raw untrusted input.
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
