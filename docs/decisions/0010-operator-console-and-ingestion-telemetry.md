# ADR 0010: Operator Console, Server-Side Session Auth, and Ingestion Telemetry

- Status: Accepted
- Date: 2026-12-16

## Context

The initial product slice (ADRs 0007–0009) shipped an authenticated API and
worker but only a foundation-status web shell. Operators now need to issue
services and inspect reconciliation safely from a browser, and need truthful
visibility into whether the worker is polling and where its cursor stands.

The following constraints still apply:

- one deployment serves one business boundary with one operator credential
  (`API_ACCESS_TOKEN`); there are no user accounts, roles, or tenant isolation;
- the API bearer token must never be exposed to browser JavaScript, HTML,
  cookies, logs, or client bundles;
- no custody, signing, transaction submission, or key handling is added;
- amounts stay exact integer base units and `uint64` identifiers stay canonical
  decimal strings;
- off-chain attributed totals must never be presented as the pooled contract's
  on-chain balance;
- the scope remains Stellar testnet, one pooled contract, and one SAC asset.

## Decision

### Operator console as a server-side BFF

- `apps/web` becomes an authenticated Next.js App Router operator console. All
  product API calls run in server components or server actions using
  server-only environment configuration; browser code never receives the API
  token, API base URL secrets, session signing key, or operator password.
- Web server variables are validated at request time:
  `API_BASE_URL`, `API_ACCESS_TOKEN` (32–512 non-whitespace characters),
  `DASHBOARD_PASSWORD` (12–256 characters, no newlines), `SESSION_SECRET`
  (32–512 non-whitespace characters), and optional display-only `ASSET_CODE`
  plus `ASSET_DECIMALS` (both or neither; 0–18 decimals). Production rejects the
  documented example secrets and requires HTTPS for non-loopback API URLs.
  No secret uses `NEXT_PUBLIC_*`.
- Operator sign-in compares the submitted password against the server-side
  configured password with SHA-256 digests and `timingSafeEqual`. Failed
  attempts are throttled in memory per instance using hashed client keys
  (default: 8 failures per 10 minutes, bounded map). Password and headers are
  never logged.
- Successful sign-in issues a stateless HMAC-SHA256 session token
  (`v1.<base64url payload>.<base64url signature>`) with `v1`, `iat`, `exp`
  (12 hours), and random `jti`. The cookie is `HttpOnly`, `SameSite=Lax`,
  `Path=/`, and `Secure` in production. Expired, tampered, malformed, or
  wrong-secret tokens are rejected server-side. Post-login redirects accept
  only same-origin absolute paths without backslashes or control characters.
- Console layouts, pages, and server actions re-check the session. Logout
  clears the cookie. There is no registration, password recovery, multi-user
  account, role, or tenant model; rotating `DASHBOARD_PASSWORD`/`SESSION_SECRET`
  is the operator revocation mechanism.
- Console routes are `/login`, `/` overview, `/invoices` (+ `new`, `[id]`),
  `/customers` (+ `new`, `[id]`), `/destinations` (+ `new`, `[id]`),
  `/payments` (attribution filters/search), and `/network` (configuration and
  ingestion state). Pages render accessible loading, empty, error, and
  not-found states.
- Next.js serves conservative headers (`X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`,
  `Strict-Transport-Security`, and a restrictive CSP for frame ancestors,
  base/form actions, and objects) and marks the app `noindex`.

### Display-only asset metadata

- The API continues to return canonical integer base-unit strings. The web
  server may receive optional `ASSET_CODE` and `ASSET_DECIMALS` solely to format
  amounts for operators using exact string/`bigint` arithmetic. No floating
  point is used, and without metadata the console displays grouped base units.
- Invoice entry in the console accepts either whole base units (when metadata
  is unset) or exact decimal asset units up to the configured precision,
  converting them to canonical positive i128 base-unit strings before calling
  the API.

### API read additions and ingestion telemetry

- New authenticated reads support the console without weakening the bearer
  boundary: `GET /v1/customers`, `GET /v1/destinations` (optional `customerId`
  or `invoiceId` filters), `GET /v1/payments` (optional `invoiceId`,
  `customerId`, `destinationId`, `unmatched`, `limit`, `offset`; offset requires
  limit), and `GET /v1/status` (configured network/contract/SAC/RPC and worker
  cursor telemetry). Existing response shapes remain arrays/records.
- `ingestion_cursors` gains nullable telemetry columns in additive migration
  `0003_ingestion_telemetry`: `last_polled_at`, `last_poll_status`
  (`idle`/`processed`/`failed`), `last_poll_error_code`, `latest_ledger`, and
  `oldest_ledger`. Only the worker writes them. Failures store stable error
  codes (for example `INGESTION_RETENTION_GAP`, `STELLAR_RPC_ERROR`,
  `INVALID_SAC_EVENT`), never raw messages, RPC payloads, or secrets. Failed
  scans do not advance `next_ledger`.
- The console derives worker health from last report freshness and last status
  (tracking the configured poll interval) instead of claiming liveness when
  telemetry is missing or stale. `/v1/status` never calls RPC itself.
- Invoice listing computes balances with two queries rather than per-invoice
  queries; exact aggregation still happens in the domain package.
- API responses add `nosniff`, `frame-options`, `referrer-policy`, and
  `cache-control: no-store` on `/v1` routes; request bodies are capped at 64
  KiB.

### Deployment

- The API and worker run as separate Node 26 processes in one container image
  on the Oracle VM, sharing a SQLite WAL volume behind Caddy TLS on loopback.
  Migrations remain explicit (`node dist/db/migrate-cli.js`); an online SQLite
  backup CLI (`db:backup`) is available for consistent copies.
- The Next.js console is deployed on Vercel with server-only environment
  variables. It reaches the API over HTTPS; no CORS is enabled on the API.

## Consequences

- Browser compromise cannot extract the API bearer token from HTML, bundles,
  or cookies; it can only ride the operator's HTTP-only session until expiry.
- Sessions are stateless; rotating `SESSION_SECRET` invalidates all sessions,
  and an individual session cannot be revoked before its 12-hour expiry without
  rotating the secret. Multi-user revocation requires a future session store.
- Login throttling is per server instance (serverless instances may reset), so
  a strong unique password and platform-level protections remain necessary.
- Telemetry is last-report-wins; it may lag reality and is bounded by poll
  interval staleness checks. Detailed failure diagnosis stays in worker logs.
- Display metadata can drift from the on-chain asset configuration; it affects
  formatting only and never ledger values, validation, or reconciliation.
- New read endpoints expose the same single-tenant data and stay protected by
  the existing bearer token; no on-chain write authority is introduced.
- The repository now depends on Next.js 16, React 19, self-hosted Fontsource
  fonts, and `uqr` for QR rendering; all are pinned in the lockfile.

## Alternatives considered

- **Browser calls the Fastify API directly with the bearer token:** rejected;
  it exposes the token to client code/storage and requires CORS.
- **Store the API token in an encrypted cookie after login:** rejected for this
  slice; the BFF keeps the long-lived bearer token strictly server-side, while
  the cookie only proves an operator session.
- **Full auth provider, NextAuth, multi-user accounts, or RBAC:** deferred;
  there is still only one operator role/tenant. Adding identities requires a new
  ADR and schema design.
- **Separate ingestion heartbeat table:** rejected; additive cursor telemetry
  covers the operator signal without another table or background writer.
- **Storing RPC error messages or payload summaries:** rejected; only stable
  codes are persisted, keeping untrusted data out of operator reads.
- **Formatting asset decimals in the API or storing metadata in SQLite:**
  rejected for now; formatting is a server-side presentation concern and the
  API remains exact base units.
- **Deploying the API/worker on serverless functions:** rejected; SQLite plus a
  long-lived poller need a persistent process and shared volume.
