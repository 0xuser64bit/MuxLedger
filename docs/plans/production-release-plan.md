# Production Console & Deployment Plan

Status: **Complete — operator console, ingestion telemetry, and production deployment verified (2026-12-16)**
Started: 2026-12-16
Predecessor: [Initial product slice plan](initial-product-slice-plan.md) (complete)
Decision: [ADR 0010](../decisions/0010-operator-console-and-ingestion-telemetry.md)

This increment turns the API-first slice into a production-ready testnet
product: a secure authenticated operator console, read/filter APIs, live
ingestion telemetry, container deployment on the Oracle VM, Vercel web hosting,
and a real end-to-end testnet demonstration.

## Commit plan

| #   | Commit                                                                          | Scope                                                                                                     | Status   |
| --- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------- |
| 20  | `feat(api): add operator listings, payment filters, and ingestion telemetry`    | Migration 0003 telemetry columns, `/v1/status`, list/filter endpoints, N+1 fix, tests                     | Complete |
| 21  | `feat(web): add authenticated operator console for issuance and reconciliation` | Server-side env, HMAC sessions, login throttle, typed API client, all console pages/forms/styles, tests   | Complete |
| 22  | `fix(api): harden response headers and request body limits`                     | Security headers, `cache-control: no-store` on `/v1`, 64 KiB body limit, SQLite online backup CLI, tests  | Complete |
| 23  | `chore(deploy): add Docker deployment stack and operations runbook`             | Dockerfile, Compose, ignore files, `docs/development/deployment.md`, `db:backup` script                   | Complete |
| 24  | `docs: document operator console, telemetry, and production deployment`         | ADR 0010, product/architecture/security/development docs, this plan, context validator, overview copy fix | Complete |

Every commit: format, lint, typecheck, tests, builds, diff review, conventional
commit without co-author trailers, and push to `origin/main`.

## Security invariants preserved

1. API bearer token, operator password, and session signing secret stay
   server-side. The browser only holds an `HttpOnly`, `Secure` (production),
   `SameSite=Lax` session cookie proving operator sign-in.
2. No custody, signing, transaction submission, private keys, or fee sponsorship
   exists in MuxLedger; testnet payments for the demo were sent from an external
   operator wallet/tool, not product code.
3. Amounts remain exact integer base units in the API and SQLite; display
   formatting uses string/`bigint` math only. `uint64` IDs remain decimal
   strings.
4. Ingestion verification, fail-closed behavior, cursor advancement rules, and
   event-ID idempotency are unchanged. Telemetry records stable codes only.
5. Missing/stale/failed worker reports are surfaced honestly; the console never
   claims live ingestion without fresh telemetry.
6. Off-chain attribution totals are visually separated from on-chain balances
   with explicit boundary copy. `W...` destinations remain off-chain records.

## Verification log

| Check                      | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JS verification baseline   | `pnpm verify`: format, lint, typecheck, 346 JS tests (domain 69, stellar 51, API 142, web 84), API/web builds, 250 context checks (CLAUDE.md 145 lines, 36 Markdown files)                                                                                                                                                                                                                                                              |
| Drizzle migration check    | `drizzle-kit check` clean; additive `0003_ingestion_telemetry.sql` applied with replay on temp/real DBs                                                                                                                                                                                                                                                                                                                                 |
| Live Docker build (arm64)  | Oracle VM built `muxledger-api:latest` from Node 26 bookworm image; API + worker containers healthy                                                                                                                                                                                                                                                                                                                                     |
| Production API over HTTPS  | `https://muxledger-api.92-4-67-109.sslip.io/health` 200, `/ready` 200; unauthenticated `/v1/status` 401 with `WWW-Authenticate: Bearer`, `cache-control: no-store`, `nosniff`, HSTS via Caddy                                                                                                                                                                                                                                           |
| Production web on Vercel   | `https://muxledger-sigma.vercel.app` login → overview; `muxledger_session` cookie observed `HttpOnly`, `Secure`, `SameSite=Lax`; API token absent from rendered HTML; console pages render live API data; CSP/frame/HSTS/nosniff headers present                                                                                                                                                                                        |
| Real testnet contract      | Deployed constructor-only pooled contract `CANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY77BAW`; asset SAC is native XLM `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` (testnet, protocol 30)                                                                                                                                                                                                                         |
| Real reconciliation demo   | Seeded 4 customers, 6 invoices, 8 destinations on production API; sent 6 real CAP-84 SAC transfers to issued `W...` destinations plus one unmatched `W...` transfer. Worker verified/attributed within seconds: 2 partial, 1 paid, 1 overpaid, 2 unpaid invoices; 4 invoice-attributed payments, 1 customer-account payment, 1 unmatched payment. Attributed total 26.0000000 XLM; expected 65.2500000 XLM; outstanding 40.0000000 XLM. |
| Browser & responsive check | Playwright drove login (wrong + correct password), customer creation, invoice creation with decimal preview, destination issuance, and captured all console routes on desktop (1440×1000) and mobile (390×844); no console/page errors; mobile nav drawer, cards, and tables verified                                                                                                                                                   |
| GitHub Actions CI          | Run `49824186196` on `e52f505` passed all three jobs: JS validation (format/lint/types/346 tests/builds/context), contracts (fmt/clippy/test/WASM build), and full-history gitleaks scan                                                                                                                                                                                                                                                |
| Secret scan                | `gitleaks dir . --config .gitleaks.toml --redact --verbose` clean after removing ignored local `.env` files; `gitleaks git` reports no leaks across full history                                                                                                                                                                                                                                                                        |

## Production deployment record

- Web: `https://muxledger-sigma.vercel.app` (Vercel project `muxledger`, root
  directory `apps/web`, Node 26.x). Operator password/API token/session secret
  are configured as server-only Vercel environment variables; no credentials are
  committed here.
- API: `https://muxledger-api.92-4-67-109.sslip.io` (Oracle VM
  `ubuntu@92.4.67.109`, Docker Compose project in `/home/ubuntu/muxledger`,
  API bound to `127.0.0.1:4410`, Caddy TLS, SQLite volume `./data`).
- Worker: runs in the same Compose project, polling Stellar testnet RPC every
  5 seconds with confirmation lag 1. `/v1/status` and `/network` show fresh
  `processed` telemetry.
- Data: 4 customers, 6 invoices, 8 immutable destinations, 6 verified payments
  (including one unmatched payment). Data is off-chain attribution only and can
  be rebuilt for a new demo deployment using the API and external wallet.

## Validation boundaries

- The live deployment is testnet-only, single-tenant, one contract/asset, and
  has no custody or signing capability. No mainnet or production funds exist.
- The testnet payments were sent with a local Stellar CLI identity stored
  outside the repository; no signing code or payer secret exists in the repo.
- Login throttling is in-memory per serverless instance; it complements a
  strong unique password but does not replace platform-level protection.
- Backups were verified locally via CLI tests and documented for operations;
  no scheduled off-host backup job was configured in this session.
- CI and live browser checks verify behavior; no load/soak testing was performed.

## Suggested next increments (each needs scope + ADR)

1. Multi-user operator accounts/RBAC and per-session revocation if the product
   moves beyond a single operator.
2. Scheduled off-host encrypted SQLite backups with restore drills.
3. Webhook subscriptions/delivery with at-least-once semantics, signing, and
   dead-letter handling.
4. Destination retirement/manual adjustment workflows with audit records.
5. Archival backfill/gap-repair tooling, mainnet readiness, and multi-asset
   configuration only after explicit operational and security decisions.

## Post-release hardening (2026-12-20)

- Added the paginated `/v1/operator/*` read model, migration `0004` ordering
  indexes, and console integration. At 6,000 payments `/payments` HTML dropped
  from 30.5 MB to ~151 KB, client navigation from ~315 ms to ~65 ms locally,
  and full loads from 23–47 requests to 17 with zero automatic prefetch renders.
- Fixed auth deep-link preservation (proxy + action `next`), customer received
  totals including customer-account payments, stale form errors, drawer/login
  focus, copy/pending layout shifts, long-string overflow, invalid-UUID 404s,
  accessible link names, API client body timeouts, RPC event error wrapping,
  cursor-ahead ingestion failure, and relative-time formatting.
- Verified with Playwright interaction/axe sweeps on desktop/mobile, 6k-payment
  pagination/search tests, empty/error/session-expiry states, migration replay,
  and `pnpm verify`.
