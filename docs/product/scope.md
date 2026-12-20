# Scope

The engineering foundation and initial product slice are complete. The
repository now ships the accepted **production console increment** (ADR 0010)
on top of that slice: a secure authenticated operator workflow, read/status
APIs, ingestion telemetry, exact display formatting, and a deployed testnet
topology.

## Initial product slice (accepted; complete)

The reconciliation core is intentionally narrow:

| Dimension         | Initial slice                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------- |
| Deployment model  | Single-tenant instance, one operator bearer token in a server environment variable                              |
| Network           | Stellar testnet only (`STELLAR_NETWORK=testnet`)                                                                |
| Contract          | One configured pooled contract (`C...`) that receives the supported asset                                       |
| Asset             | One configured Stellar Asset Contract (`C...`) and its base units                                               |
| Address type      | CAP-84 muxed contract addresses (`W...`)                                                                        |
| Issuance          | Operator API to create customers, invoices, and immutable virtual destinations                                  |
| Attribution       | Destination → customer/invoice association; invoices store exact expected amounts                               |
| Chain integration | Worker polls official Stellar RPC `getEvents`; confirms matching transactions with `getTransaction`             |
| Persistence       | Off-chain SQLite ledger with canonical identifiers, exact integer amounts, unique event IDs, explicit migration |
| Reconciliation    | Derived invoice paid/outstanding totals and `unpaid`/`partial`/`paid`/`overpaid` status from verified payments  |
| Custody           | None: no keys, signing, transaction submission, fee sponsorship, or custody                                     |
| Surface           | Authenticated HTTP API (`/v1`), public health/readiness probes, and authenticated operator console              |

### Product questions answered by this slice

- Which contract, asset, and network are in scope?
- Which immutable `W...` destination was issued, and which customer/invoice
  does it belong to?
- Did a verified successful on-chain transaction emit a SAC `transfer` to the
  configured contract carrying the expected `to_muxed_id` and positive amount?
- Has that event already been recorded? (Enforced by the database event ID
  uniqueness and atomic insert.)
- What exact amount has been attributed to an invoice, and what remains
  outstanding? (Derived from verified payment rows, never floats.)
- Is the worker polling, where is its cursor, and did its last scan succeed?
  (Last-writer telemetry on the cursor; stable error codes only.)
- How does an operator issue services, inspect payments, and reconcile from a
  browser without exposing the API token? (Server-side Next.js console with
  HMAC-signed `HttpOnly` session cookie.)

## Production console increment (accepted; complete — ADR 0010)

- Authenticated Next.js operator console (`apps/web`) with server-side API
  calls, constant-time password verification, login throttling, and stateless
  HMAC session cookies; no token or secret reaches browser JavaScript.
- Workflows: overview position, invoices (list/new/detail with QR and inline
  destination issuance), customers (list/new/detail), destinations
  (list/new/detail), payments with attribution filters, and network/ingestion
  status.
- Optional display-only `ASSET_CODE`/`ASSET_DECIMALS` formatting on the web
  server; API and storage remain exact integer base units.
- Authenticated `GET /v1/customers`, filtered `GET /v1/destinations`, filtered
  and paginated `GET /v1/payments`, read-only `GET /v1/status`, and paginated
  `/v1/operator/*` console read views with server-side search, filters, joined
  labels, counts, and exact filtered totals.
- Additive ingestion telemetry migration (`0003_ingestion_telemetry`) and
  operator-facing stale/failed worker states.
- Docker deployment of API/worker behind Caddy TLS on the Oracle VM, Vercel
  hosting for the web console, and explicit SQLite online backups.

## Explicitly out of scope

- multi-user accounts, registration, roles, RBAC, or tenant isolation beyond
  the single-operator session model;
- mainnet, multiple contracts, multiple assets, or dynamic asset onboarding;
- webhook delivery or outbound subscriber notifications;
- payment initiation, wallet integration, signing, custody, or key management;
- custom Soroban contract logic; the contract shell stays a toolchain probe;
- archival backfill for RPC retention gaps, transaction reversal workflows,
  manual matching/correction UI, destination retirement, and accounting-grade
  general ledger/reporting;
- scheduled off-host backup automation, real-time streaming
  subscriptions/WebSockets, analytics warehouses, fiat rails, or cross-chain
  integration.

## Completed foundation scope

The foundation remains in the repository and is continuously verified:

- pnpm monorepo, strict TypeScript, ESLint, Prettier, Vitest, tsup, and Next.js.
- Fastify API with validated configuration, structured redacted logging,
  centralized errors, health/readiness, hardened headers, graceful shutdown,
  and SQLite/Drizzle with explicit migrations.
- Separate worker process with lifecycle management and SIGINT/SIGTERM handling.
- Pure domain identifier primitives and the Stellar SDK adapter boundary.
- Standalone Rust/Soroban toolchain workspace with a minimal contract shell.
- AI-native Claude Code context, rules, read-only reviewers, project migration
  skill, plugin settings, Stellar Docs MCP, and context validator.
- GitHub Actions CI, dependency updates, and secret scanning.

See [Non-goals](non-goals.md) for durable exclusions.
