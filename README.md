# MuxLedger

MuxLedger is Stellar-native virtual-account reconciliation infrastructure. It
issues CAP-84 muxed contract destinations (`W...`), associates them with
customers and invoices, verifies incoming SAC payments from Stellar RPC, and
derives exact off-chain reconciliation state.

> **Current status:** the engineering foundation is complete and the **initial
> product slice is implemented and verified**: single-tenant bearer-authenticated
> API, immutable testnet CAP-84 destination issuance, exact `i128` amounts,
> verified idempotent RPC ingestion worker, and derived invoice reconciliation
> queries. Custody/signing, mainnet, multi-tenant auth, webhook delivery, custom
> contract logic, and operator dashboard workflows remain intentionally out of
> scope. See [Scope](docs/product/scope.md) and
> [Non-goals](docs/product/non-goals.md).

## Quick start

Prerequisites: Node.js 26 LTS (`.nvmrc` pins the CI patch), pnpm 12.18.0, and
Rust 1.99.1. Stellar CLI 30.1.0 is required for contract WASM builds. Full
instructions: [Local setup](docs/development/local-setup.md).

```bash
pnpm install --frozen-lockfile
cp .env.example apps/api/.env
pnpm env:check
pnpm db:migrate
```

Run in separate terminals:

```bash
pnpm dev:api      # Fastify API: http://127.0.0.1:3001
pnpm dev:web      # Status dashboard: http://localhost:3000
pnpm dev:worker   # Worker; RPC polling only when INGESTION_ENABLED=true
```

Verify:

```bash
pnpm verify           # format, lint, typecheck, 265 JS tests, builds, AI context
pnpm contracts:check  # Rust fmt/clippy/test + Stellar CLI WASM build
pnpm verify:all       # both (needs Stellar CLI on PATH)
```

`.env.example` contains valid local placeholder values for development/tests;
production rejects those placeholders. Replace `API_ACCESS_TOKEN`,
`STELLAR_CONTRACT_ID`, and `STELLAR_ASSET_CONTRACT_ID` with real testnet values
for actual operation, and enable `INGESTION_ENABLED` only after configuring them.
See [Environment Variables](docs/development/environment.md).

## Implemented HTTP API

- **Public probes:** `GET /health`, `GET /ready`.
- **Authenticated (`/v1`, `Authorization: Bearer <API_ACCESS_TOKEN>`):**

| Method & path              | Behavior                                                                                                       |
| -------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `POST /v1/customers`       | Create customer (`name`, optional unique `externalRef`)                                                        |
| `GET /v1/customers`        | List customers                                                                                                 |
| `GET /v1/customers/:id`    | Read customer                                                                                                  |
| `POST /v1/invoices`        | Create invoice for customer (`reference`, exact positive `i128` `amountMinor` base-unit string)                |
| `GET /v1/invoices`         | List invoices with derived paid/outstanding/status                                                             |
| `GET /v1/invoices/:id`     | Read invoice reconciliation: `paidAmountMinor`, `outstandingAmountMinor`, `unpaid`/`partial`/`paid`/`overpaid` |
| `POST /v1/destinations`    | Issue immutable `W...` destination for a customer or invoice                                                   |
| `GET /v1/destinations`     | List destinations, optionally filtered by `customerId` or `invoiceId`                                          |
| `GET /v1/destinations/:id` | Read destination                                                                                               |
| `GET /v1/payments`         | List verified payments; optional `invoiceId`, `customerId`, `destinationId`, `unmatched`, `limit`/`offset`     |
| `GET /v1/status`           | Read configured Stellar scope and worker ingestion cursor/telemetry                                            |

Errors use `{ "error": { "code": "...", "message": "...", "requestId": "..." } }`.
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
fail-closed retention/verification errors. See
[ADR 0009](docs/decisions/0009-verified-rpc-ingestion-and-reconciliation.md) and
[Data flows](docs/architecture/data-flows.md).

## Repository map

| Path               | Responsibility                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------- |
| `apps/api`         | Fastify API, authenticated `/v1` product modules, worker ingestion, SQLite/Drizzle persistence and migrations |
| `apps/web`         | Next.js foundation-status shell and API reachability probe (no product UI yet)                                |
| `packages/domain`  | Pure exact `uint64`/`i128` and invoice-balance primitives                                                     |
| `packages/stellar` | Only backend SDK boundary: addresses, SAC events, RPC client, test fixtures                                   |
| `contracts`        | Standalone Rust/Soroban toolchain workspace (constructor-only shell)                                          |
| `docs`             | Product, architecture, ADRs, development guides, plans                                                        |
| `.claude`          | Claude Code rules, reviewers, migration skill, plugin/MCP settings                                            |

## Architecture and decisions

- [Architecture overview](docs/architecture/overview.md)
- [Component responsibilities](docs/architecture/components.md)
- [Data flows](docs/architecture/data-flows.md)
- [Architecture Decision Records](docs/decisions/README.md):
  foundation 0001–0006; product slice 0007 (auth/network/no custody), 0008
  (issuance/exact amounts/attribution), 0009 (verified ingestion/reconciliation)
- [Initial product slice plan](docs/plans/initial-product-slice-plan.md)
- [Foundation implementation plan](docs/plans/foundation-implementation-plan.md)

Verified versions: Node.js 26 LTS, pnpm 12.18.0, TypeScript 6.0.3, Next.js
16.5.2 / React 19.3.1, Fastify 5.12.10, Drizzle 0.45.4 + `better-sqlite3` 13.2.0,
`@stellar/stellar-sdk` 17.5.0, Rust 1.99.1, `soroban-sdk` 30.0.0, Stellar CLI
30.1.0.

## Documentation

Product: [overview](docs/product/overview.md), [scope](docs/product/scope.md),
[glossary](docs/product/glossary.md), [non-goals](docs/product/non-goals.md).

Development: [local setup](docs/development/local-setup.md),
[environment](docs/development/environment.md),
[testing](docs/development/testing.md),
[debugging](docs/development/debugging.md), [security policy](SECURITY.md).

AI-native context: [CLAUDE.md](CLAUDE.md), `.claude/rules/`, `.claude/agents/`,
`.claude/skills/database-migration/`, `.claude/settings.json`, and
[`.mcp.json`](.mcp.json) (official read-only Stellar Docs MCP). Project-enabled
Claude plugins (Superpowers, Security Guidance, Context7, TypeScript/Rust LSPs,
Stellar Dev) are installed per user as documented in Local setup.

## Security

Non-negotiable rules: exact integer accounting (no floating-point money),
canonical string `uint64` identifiers (never JS `number`), verified chain data,
at-least-once idempotent ingestion designed fail-closed, no exposed secrets or
custody keys, and strict separation of off-chain attribution from pooled
on-chain balances. Read [SECURITY.md](SECURITY.md) before handling credentials
or extending chain functionality.

## License

Proprietary and unlicensed at this stage. All rights reserved.
