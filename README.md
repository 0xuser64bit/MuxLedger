# MuxLedger

MuxLedger is Stellar-native virtual-account reconciliation infrastructure. It
issues CAP-84 muxed contract destinations (`W...`), associates them with
customers and invoices, verifies incoming SAC payments from Stellar RPC, and
derives exact off-chain reconciliation state for operators.

> **Current status:** production-ready testnet product slice implemented and
> deployed. The authenticated Next.js operator console, bearer-protected Fastify
> API, verified idempotent RPC ingestion worker, exact integer reconciliation,
> ingestion telemetry, and Docker deployment are live on Stellar testnet.
> Custody/signing, mainnet, multi-tenant auth/roles, webhooks, custom contract
> logic, and archival backfill remain intentionally out of scope. See
> [Scope](docs/product/scope.md), [Non-goals](docs/product/non-goals.md), and
> [ADR 0010](docs/decisions/0010-operator-console-and-ingestion-telemetry.md).

## Live testnet deployment

- **Operator console:** <https://muxledger-sigma.vercel.app> (operator sign-in
  password is held outside Git; request it from the operator).
- **API probes:** <https://muxledger-api.92-4-67-109.sslip.io/health> and
  `/ready`. All `/v1/*` routes require the bearer token.
- Deployed against the constructor-only pooled testnet contract
  `CANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY77BAW` and the native XLM
  Stellar Asset Contract `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`.
  Operational details live in [Deployment](docs/development/deployment.md).

## Quick start

Prerequisites: Node.js 26 LTS (`.nvmrc` pins the CI patch), pnpm 12.18.0, and
Rust 1.99.1. Stellar CLI 30.1.0 is required for contract WASM builds. Full
instructions: [Local setup](docs/development/local-setup.md).

```bash
pnpm install --frozen-lockfile
cp .env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
pnpm env:check
pnpm db:migrate
```

Run in separate terminals:

```bash
pnpm dev:api      # Fastify API: http://127.0.0.1:3001
pnpm dev:web      # Operator console: http://localhost:3000
pnpm dev:worker   # Worker; RPC polling only when INGESTION_ENABLED=true
```

Sign in at <http://localhost:3000/login> with the example local password from
`apps/web/.env.example` (`local-operator-password-change-me`). Production rejects
all example secrets and placeholder contracts.

Verify:

```bash
pnpm verify           # format, lint, typecheck, 346 JS tests, builds, AI context
pnpm contracts:check  # Rust fmt/clippy/test + Stellar CLI WASM build
pnpm verify:all       # both (needs Stellar CLI on PATH)
```

`.env.example` contains valid local placeholder values for development/tests;
production rejects those placeholders. Replace `API_ACCESS_TOKEN`,
`STELLAR_CONTRACT_ID`, and `STELLAR_ASSET_CONTRACT_ID` with real testnet values
for actual operation, enable `INGESTION_ENABLED` only after configuring them,
and set unique server-only web secrets (`API_ACCESS_TOKEN`, `DASHBOARD_PASSWORD`,
`SESSION_SECRET`). See [Environment Variables](docs/development/environment.md).

## Operator console

`apps/web` is a server-rendered Next.js App Router console with a server-side
BFF. The API token, operator password, and session signing key stay in
server-only environment variables; the browser only holds an HMAC-signed
`HttpOnly`, `Secure` (production), `SameSite=Lax` session cookie.

| Route                       | Workflow                                                                                 |
| --------------------------- | ---------------------------------------------------------------------------------------- |
| `/login`                    | Operator sign-in with constant-time password check and in-memory attempt throttling      |
| `/`                         | Attribution position, ingestion health, recent verified payments, open invoices          |
| `/invoices`                 | Status tabs/search, exact expected/received/outstanding totals, derived status           |
| `/invoices/new`             | Create an invoice with exact decimal-to-base-unit conversion preview                     |
| `/invoices/:id`             | Balance progress, destination(s) with QR/copy, inline issuance, verified payment history |
| `/customers`                | Customer ledger totals and search                                                        |
| `/customers/new`, `/:id`    | Create/read customers, their invoices, destinations, and customer-attributed payments    |
| `/destinations`             | List immutable `W...` addresses, owners, and muxed IDs                                   |
| `/destinations/new`, `/:id` | Issue destinations; view address plaque, QR, invoice attribution, and payments           |
| `/payments`                 | Verified payments with attribution tabs/search (invoice, customer account, unmatched)    |
| `/network`                  | Configured testnet scope, worker cursor telemetry, and security boundaries               |

Console lists paginate 25 rows from the `/v1/operator/*` read model and
disable eager link prefetch so dynamic routes are not rendered for every
visible link. Console design is responsive, keyboard accessible, and uses self-hosted
variable fonts with reduced-motion support. Invoices show only verified
payments attributed through their destinations; unmatched and customer-only
payments remain visible on Payments/Overview without affecting invoice totals.

## Implemented HTTP API

- **Public probes:** `GET /health`, `GET /ready`.
- **Authenticated (`/v1`, `Authorization: Bearer <API_ACCESS_TOKEN>`):**

| Method & path                   | Behavior                                                                                                          |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `POST /v1/customers`            | Create customer (`name`, optional unique `externalRef`)                                                           |
| `GET /v1/customers`             | List customers                                                                                                    |
| `GET /v1/customers/:id`         | Read customer                                                                                                     |
| `POST /v1/invoices`             | Create invoice for customer (`reference`, exact positive `i128` `amountMinor` base-unit string)                   |
| `GET /v1/invoices`              | List invoices with derived paid/outstanding/status; optional `customerId`                                         |
| `GET /v1/invoices/:id`          | Read invoice reconciliation: `paidAmountMinor`, `outstandingAmountMinor`, `unpaid`/`partial`/`paid`/`overpaid`    |
| `POST /v1/destinations`         | Issue immutable `W...` destination for a customer or invoice                                                      |
| `GET /v1/destinations`          | List destinations, optionally filtered by `customerId` or `invoiceId`                                             |
| `GET /v1/destinations/:id`      | Read destination                                                                                                  |
| `GET /v1/payments`              | List verified payments; optional `invoiceId`, `customerId`, `destinationId`, `unmatched`, `limit`/`offset`        |
| `GET /v1/operator/overview`     | Console read model: counts, exact totals, newest payments, attention invoices                                     |
| `GET /v1/operator/customers`    | Paginated/searchable customers with invoice counts and exact received (incl. customer-account)/outstanding totals |
| `GET /v1/operator/invoices`     | Paginated/searchable invoices (`status`, `q`) with customer names, counts, exact filtered totals                  |
| `GET /v1/operator/destinations` | Paginated/searchable destinations with customer/invoice labels and linked/customer-only counts                    |
| `GET /v1/operator/payments`     | Paginated/searchable payments (`attribution`, `q`) with labels, tab counts, exact filtered total                  |
| `GET /v1/status`                | Read configured Stellar scope and worker ingestion cursor/telemetry                                               |

Errors use `{ "error": { "code": "...", "message": "...", "requestId": "..." } }`
with `cache-control: no-store` and conservative security headers on `/v1`.
Issuance is off-chain only: no accounts, contracts, or balances are created
on-chain, and no signing/custody capability exists.

Example flow (after sourcing `apps/api/.env`):

```bash
BASE=http://127.0.0.1:3001
AUTH="authorization: Bearer $API_ACCESS_TOKEN"

CUSTOMER_ID=$(curl -fsS -X POST "$BASE/v1/customers" -H "$AUTH" \
  -H 'content-type: application/json' -d '{"name":"Acme"}' | jq -r .id)
INVOICE_ID=$(curl -fsS -X POST "$BASE/v1/invoices" -H "$AUTH" \
  -H 'content-type: application/json' \
  -d "{\"customerId\":\"$CUSTOMER_ID\",\"reference\":\"INV-001\",\"amountMinor\":\"10000000\"}" \
  | jq -r .id)
curl -fsS -X POST "$BASE/v1/destinations" -H "$AUTH" \
  -H 'content-type: application/json' -d "{\"invoiceId\":\"$INVOICE_ID\"}" | jq
```

## Worker ingestion

With `INGESTION_ENABLED=true`, the worker polls official Stellar RPC
`getEvents` for the configured SAC contract, verifies matching transactions via
`getTransaction`, strictly decodes CAP-84 SAC transfer events, and inserts
payments keyed by the RPC event ID. It handles confirmation lag, cursor
initialization, pagination, duplicate replay, unmatched payments, and
fail-closed retention/verification errors. Each successful, idle, or failed poll
records stable telemetry (last polled time, status, error code, RPC ledgers) on
the cursor for `/v1/status` and `/network` without storing raw messages or
payloads. See [ADR 0009](docs/decisions/0009-verified-rpc-ingestion-and-reconciliation.md),
[ADR 0010](docs/decisions/0010-operator-console-and-ingestion-telemetry.md), and
[Data flows](docs/architecture/data-flows.md).

## Production deployment

- `apps/web` deploys to Vercel from the monorepo root with Root Directory
  `apps/web`; all secrets are server-only Vercel environment variables.
- `apps/api` builds a Node 26 Docker image; API and worker run under Docker
  Compose on the Oracle VM behind Caddy TLS, sharing the SQLite WAL volume.
- Migrations are explicit (`node dist/db/migrate-cli.js`); consistent online
  backups use `node dist/db/backup-cli.js` or `pnpm db:backup ./path.db`.
- Full topology, environment, deploy, Caddy, backup, and rotation instructions:
  [Deployment](docs/development/deployment.md).

## Repository map

| Path               | Responsibility                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| `apps/api`         | Fastify API, operator reads/status, bearer auth, worker ingestion, SQLite/Drizzle persistence, backup CLI |
| `apps/web`         | Authenticated Next.js operator console (server-side BFF, sessions, all product workflows)                 |
| `packages/domain`  | Pure exact `uint64`/`i128` and invoice-balance primitives                                                 |
| `packages/stellar` | Only backend SDK boundary: addresses, SAC events, RPC client, test fixtures                               |
| `contracts`        | Standalone Rust/Soroban toolchain workspace (constructor-only shell)                                      |
| `docs`             | Product, architecture, ADRs, development guides, deployment runbook, plans                                |
| `.claude`          | Claude Code rules, reviewers, migration skill, plugin/MCP settings                                        |

## Architecture and decisions

- [Architecture overview](docs/architecture/overview.md)
- [Component responsibilities](docs/architecture/components.md)
- [Data flows](docs/architecture/data-flows.md)
- [Architecture Decision Records](docs/decisions/README.md):
  foundation 0001–0006; product slice 0007 (auth/network/no custody), 0008
  (issuance/exact amounts/attribution), 0009 (verified ingestion/reconciliation),
  0010 (operator console, session auth, ingestion telemetry)
- [Initial product slice plan](docs/plans/initial-product-slice-plan.md)
- [Production release plan](docs/plans/production-release-plan.md)
- [Foundation implementation plan](docs/plans/foundation-implementation-plan.md)

Verified versions: Node.js 26 LTS, pnpm 12.18.0, TypeScript 6.0.3, Next.js
16.5.2 / React 19.3.1, Fastify 5.12.10, Drizzle 0.45.4 + `better-sqlite3` 13.2.0,
`@stellar/stellar-sdk` 17.5.0, Rust 1.99.1, `soroban-sdk` 30.0.0, Stellar CLI
30.1.0. Deployment: Docker Compose on Oracle VM (arm64) behind Caddy plus Vercel.

## Documentation

Product: [overview](docs/product/overview.md), [scope](docs/product/scope.md),
[glossary](docs/product/glossary.md), [non-goals](docs/product/non-goals.md).

Development: [local setup](docs/development/local-setup.md),
[environment](docs/development/environment.md),
[testing](docs/development/testing.md),
[debugging](docs/development/debugging.md),
[deployment](docs/development/deployment.md), [security policy](SECURITY.md).

AI-native context: [CLAUDE.md](CLAUDE.md), `.claude/rules/`, `.claude/agents/`,
`.claude/skills/database-migration/`, `.claude/settings.json`, and
[`.mcp.json`](.mcp.json) (official read-only Stellar Docs MCP). Project-enabled
Claude plugins (Superpowers, Security Guidance, Context7, TypeScript/Rust LSPs,
Stellar Dev) are installed per user as documented in Local setup.

## Security

Non-negotiable rules: exact integer accounting (no floating-point money),
canonical string `uint64` identifiers (never JS `number`), verified chain data,
at-least-once idempotent ingestion designed fail-closed, no exposed secrets or
custody keys, server-side session/BFF token isolation, and strict separation of
off-chain attribution from pooled on-chain balances. Read
[SECURITY.md](SECURITY.md) before handling credentials or extending chain
functionality.

## License

Proprietary and unlicensed at this stage. All rights reserved.
