<div align="center">
  <img src="assets/logo.svg" alt="MuxLedger" width="440" />

  <p><strong>Virtual accounts for Stellar — reconciled to the base unit.</strong></p>

  <p>
    Issue CAP-84 muxed contract destinations (<code>W...</code>), verify incoming SAC payments from
    Stellar RPC, and reconcile every invoice with exact integer accounting.
  </p>

  <p>
    <a href="https://muxledger-sigma.vercel.app/demo">Live read-only demo</a> ·
    <a href="https://muxledger-sigma.vercel.app/demo.mp4">Watch demo video</a> ·
    <a href="https://muxledger-api.92-4-67-109.sslip.io/health">API health</a> ·
    <a href="#how-to-run">How to run</a> ·
    <a href="docs/architecture.md">Architecture</a> ·
    <a href="SECURITY.md">Security</a>
  </p>

  <p>
    <img alt="MIT License" src="https://img.shields.io/badge/license-MIT-0f211f" />
    <img alt="Stellar testnet" src="https://img.shields.io/badge/network-Stellar%20testnet-39b79d" />
    <img alt="Protocol 30 / CAP-84" src="https://img.shields.io/badge/protocol-30%20%C2%B7%20CAP--84-0f211f" />
    <a href="https://github.com/0xuser64bit/MuxLedger/actions/workflows/ci.yml">
      <img alt="CI status" src="https://github.com/0xuser64bit/MuxLedger/actions/workflows/ci.yml/badge.svg" />
    </a>
  </p>

  <img src="assets/console-overview.png" alt="MuxLedger operator console overview with live Stellar testnet ingestion" width="920" />
  <p><sub>Operator console after ingesting a real CAP-84 testnet payment (INV-2026-017, ledger 6,387,131).</sub></p>
</div>

## What is MuxLedger?

MuxLedger is Stellar-native virtual-account reconciliation infrastructure. A
business hands out a unique payment address to every customer or invoice — all
of them route to **one pooled Stellar contract** — and MuxLedger verifies the
incoming payment events, attributes each payment off-chain, and tracks exact
invoice balances.

It is built on **CAP-84 muxed contract addresses** (`W...`), introduced in
Protocol 30 "Bell" (November 2026):

```text
W... destination  =  pooled contract C...  +  uint64 muxed ID
                         │
Payer sends XLM or another Stellar asset to the W... address
                         │
                         ▼
Stellar Asset Contract credits the base C... contract and emits:
  topics: [ "transfer", from, C..., "native" ]
  data:   { amount: i128, to_muxed_id: u64 }
                         │
                         ▼
MuxLedger worker verifies the event + transaction, then attributes the
payment to the matching destination, customer, and invoice.
```

**No per-customer contract deployments. No on-chain accounts per receiver.
No custody, signing, or transaction submission. No floating-point money.**

### Why this matters

Smart-contract-based payment flows on Stellar could not use transaction memos
the way classic account payments can. Before CAP-84, a platform that wanted to
attribute payments had to deploy and manage a separate contract per customer or
lose the per-payer identifier. CAP-84 closes that gap by encoding a `uint64`
multiplexing identifier directly inside a contract address, and the SAC reports
it as `to_muxed_id` on every transfer event.

A raw `W...` address is necessary but not sufficient. A business also needs
issuance, customer/invoice attribution, verified and idempotent event ingestion,
reconciliation, and an operator surface. MuxLedger provides that off-chain
operational layer while keeping the on-chain movement of funds in the payer's
own wallet.

### Who it's for

- **Payment service providers and fintech platforms** accepting XLM or issued
  stablecoins on Stellar who need one deposit address per customer or invoice.
- **Marketplaces, merchants, and accounts-receivable teams** reconciling
  on-chain payments against expected invoice amounts.
- **Wallets, on-ramps, and Soroban apps** that want a verified, non-custodial
  attribution layer for pooled contract deposits.
- **Agent-payment platforms** (x402/MPP style flows) that need per-payment
  destination IDs without managing a contract per agent or customer.

The 2026 Stellar network shipped the primitives this builds on: Protocol 30
muxed contract addresses, SAC events with `to_muxed_id`, and a growing
real-world asset and payments ecosystem. MuxLedger is the reconciliation layer
that makes those primitives usable by an operations team.

## What's included

| Capability                      | What it does                                                                                                                                                                                                      |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CAP-84 destination issuance** | Issues immutable `W...` addresses backed by your pooled contract, with a CSPRNG `uint64` identifier that never touches JavaScript `number`.                                                                       |
| **Customers & invoices**        | Associates destinations with customers and invoices; stores reference and expected amount as canonical `i128` base-unit strings.                                                                                  |
| **Verified RPC ingestion**      | Worker polls official Stellar RPC `getEvents`, strictly decodes SAC transfers, confirms every transaction with `getTransaction`, and inserts payments keyed by the RPC event ID.                                  |
| **Fail-closed cursor**          | Confirmation lag, retention-gap checks, replay-safe idempotency, and stable telemetry error codes. Cursor advances only after a complete verified scan.                                                           |
| **Exact reconciliation**        | `paidAmountMinor`, `outstandingAmountMinor`, and derived `unpaid` / `partial` / `paid` / `overpaid` status use `bigint`; unmatched and customer-account payments are visible but never mixed into invoice totals. |
| **Operator console**            | Server-rendered Next.js console with login, overview, invoices, customers, destinations, payments, QR codes, copy buttons, and network telemetry. All API calls and secrets stay server-side.                     |
| **Operator read model**         | Paginated, searchable `/v1/operator/*` APIs with exact filtered totals and joined labels.                                                                                                                         |
| **Secure boundaries**           | Single-tenant bearer API, HMAC-signed `HttpOnly` session cookie, security headers, 64 KiB body cap, explicit migrations, and online SQLite backup CLI.                                                            |

## Screenshots

<table>
  <tr>
    <td width="50%">
      <img src="assets/console-invoice.png" alt="Invoice detail with received amount, payment destination QR code, and verified payment history" />
      <br /><sub><strong>Invoice reconciliation</strong> — live testnet payment attributed to INV-2026-017.</sub>
    </td>
    <td width="50%">
      <img src="assets/console-network.png" alt="Network and ingestion page showing live worker cursor telemetry and security boundaries" />
      <br /><sub><strong>Network & ingestion</strong> — configured testnet scope, worker cursor telemetry, and boundaries.</sub>
    </td>
  </tr>
</table>

## Live deployment & testnet proof

- **Live read-only demo:** <https://muxledger-sigma.vercel.app/demo>
  (anonymous read-only session over the seeded demo workspace; creation
  actions are disabled and the API token stays server-side).
- **34-second walkthrough video:**
  <https://muxledger-sigma.vercel.app/demo.mp4> (also committed at
  [`apps/web/public/demo.mp4`](apps/web/public/demo.mp4)) — login → overview →
  invoices → partial invoice with CAP-84 destination QR → verified payments →
  live ingestion telemetry.
- **Operator console:** <https://muxledger-sigma.vercel.app> (password-protected
  single-tenant operator console; full local access via the quickstart below).
- **API:** <https://muxledger-api.92-4-67-109.sslip.io> — public `/health` and
  `/ready`; `/v1/*` requires the bearer token.
- **Network:** Stellar testnet (Protocol 30), native XLM.
- **Pooled contract (CAP-84 destination base):**
  [`CANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY77BAW`](https://stellar.expert/explorer/testnet/contract/CANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY77BAW)
- **Asset SAC:** [`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC)
  (native XLM Stellar Asset Contract)
- **Contract creator / demo payer:**
  [`GD66IDID76GFI3D7E3KQ4IKSZGA3YFQ764NGW4ULMN3JCM3RO4MPONIG`](https://stellar.expert/explorer/testnet/account/GD66IDID76GFI3D7E3KQ4IKSZGA3YFQ764NGW4ULMN3JCM3RO4MPONIG)

Real CAP-84 SAC transfers verified by the product (all `SUCCESS`, all
targeting the pooled contract with distinct muxed IDs):

| Ledger    | Amount   | Destination (`W...`)                                                                | Muxed ID             | Transaction                                                                                                                                              |
| --------- | -------- | ----------------------------------------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 6,387,131 | 2.5 XLM  | `WANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY76QOQJITM7SO7GRBTO`             | 4742371938176458548  | [`df07f090…5859`](https://stellar.expert/explorer/testnet/tx/df07f090b72e7596cd2f83423db2586026e4362b419f2a3ccd653ff1e09d5859) — ingested live by worker |
| 6,281,206 | 5 XLM    | `WANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY77Q6WJCIDANX45J6HC`             | 14111546266533428458 | [`9d8094a0…2afb`](https://stellar.expert/explorer/testnet/tx/9d8094a0a41823f2f120524d0681995b988f49c341b5a1082376320e6d5a2afb)                           |
| 6,281,239 | 8 XLM    | `WANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY77BXWFO7XKDVO3TCN2`             | 9725008546655809244  | [`4456b132…cf57`](https://stellar.expert/explorer/testnet/tx/4456b1321332a5eeecb7efb93cde5a5dcf060ef924a5dd34c91f7ac00fdacf57)                           |
| 6,281,241 | 4 XLM    | `WANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY76EEAXLNNPJMYHANVC`             | 1189155750709401656  | [`3737c952…4c65`](https://stellar.expert/explorer/testnet/tx/3737c952664d129ec5009c501f60a48bf696ee70827b55fe1cbdea20195b4c65)                           |
| 6,281,242 | 9 XLM    | `WANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY777T2QFEG35SFYBFH4`             | 18337110980874880448 | [`67b73fe3…4042`](https://stellar.expert/explorer/testnet/tx/67b73fe3eed577496378c2e4520d4a7e675f233f9ae6d3ef10e442d7b5ec4042)                           |
| 6,281,244 | 1.25 XLM | `WANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY77LQFJZ7GGGI7WFTKA`             | 12539515042218450865 | [`fd7b750a…9b42`](https://stellar.expert/explorer/testnet/tx/fd7b750a98803bef5599674734cb55b19422f9f6b9a76fb03c5f2d9c3f0c9b42)                           |
| 6,281,246 | 0.75 XLM | `WANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY76AAAAAAAABTZGKPVI` (unmatched) | 424242               | [`13da5cce…0bb4`](https://stellar.expert/explorer/testnet/tx/13da5ccee73ace03af2894c100ba2489f91689843f0308a77406bb657f680bb4)                           |

The contract is intentionally a minimal deployed Soroban constructor shell —
CAP-84 and SAC events provide the on-chain behavior; MuxLedger supplies the
off-chain reconciliation layer. See [`contracts/README.md`](contracts/README.md)
for toolchain, build, and deploy steps. Two earlier smoke-test transfers to the
same contract also succeeded on ledger 6,278,770 (1 XLM) and 6,279,078 (5 XLM).

> RPC event retention is about seven days, so older demo ledgers may not be
> replayable from a fresh RPC cursor after that window. Transaction hashes
> remain verifiable in public Stellar history. The local demo fixture below
> replays these exact verified events for UI exploration.

## How to run

### Prerequisites

- **Node.js 26 LTS** (`>=26.0.0 <27`; `.nvmrc` pins 26.15.0)
- **pnpm 12.18.0** (`package.json#packageManager`)
- Optional for contracts only: **Rust 1.99.1** and **Stellar CLI 30.1.0**
  (see `contracts/rust-toolchain.toml`)

### Quick start (local demo)

```bash
git clone https://github.com/0xuser64bit/MuxLedger.git
cd MuxLedger

pnpm install --frozen-lockfile
cp .env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local

pnpm env:check
pnpm db:migrate
pnpm db:seed:demo     # optional: sample workspace from the real testnet transfers above
pnpm dev              # starts API on :3001 and console on :3000
```

Open <http://localhost:3000/login> and sign in with the example local operator
password from `apps/web/.env.local` (`local-operator-password-change-me`).
`pnpm dev` starts the Fastify API and the Next.js console together. The worker
is a separate process:

```bash
pnpm dev:worker       # ingestion polls only when INGESTION_ENABLED=true
```

**What `pnpm db:seed:demo` is:** a deterministic local UI fixture containing 3
customers, 5 invoices, 6 destinations, and 7 payments. It replays the seven real
CAP-84 testnet transfers listed above directly into SQLite so you can explore
the console immediately without waiting for RPC history. It makes no RPC calls
and is clearly a local fixture — not live ingestion. To watch **live verified
ingestion**, set `INGESTION_ENABLED=true` in `apps/api/.env`, run
`pnpm dev:worker`, issue a destination in the console, and send testnet XLM to
that `W...` address from any funded testnet wallet. The worker verifies the SAC
event and transaction and attributes the payment within seconds. Live worker
telemetry appears on `/network` and at `GET /v1/status`.

The default contract IDs in `.env.example` point to the public testnet
deployment; the bearer token, operator password, and session secret are local
placeholders and are rejected when `NODE_ENV=production`. Replace them with
unique server-only secrets for any shared deployment.

### Environment variables

API / worker (`apps/api/.env`, copied from `.env.example`):

| Variable                     | Required | Description                                                                                      |
| ---------------------------- | -------- | ------------------------------------------------------------------------------------------------ |
| `API_ACCESS_TOKEN`           | Yes      | 32–512 non-whitespace chars. Single-tenant bearer token for `/v1/*`. Secret.                     |
| `STELLAR_CONTRACT_ID`        | Yes      | Pooled contract `C...` that receives the asset and appears as the SAC event `to`.                |
| `STELLAR_ASSET_CONTRACT_ID`  | Yes      | Asset SAC `C...` whose events are ingested (native XLM by default).                              |
| `STELLAR_RPC_URL`            | No       | Official testnet RPC default `https://soroban-testnet.stellar.org`. HTTPS or loopback HTTP only. |
| `STELLAR_NETWORK`            | No       | Only `testnet` is accepted.                                                                      |
| `DATABASE_PATH`              | No       | SQLite path, default `./data/muxledger.db`.                                                      |
| `INGESTION_ENABLED`          | No       | `false` by default; set `true` to let the worker poll RPC.                                       |
| `INGESTION_POLL_INTERVAL_MS` | No       | Default `5000` (1000–300000).                                                                    |
| `INGESTION_CONFIRMATION_LAG` | No       | Default `1` ledger (0–100).                                                                      |
| `INGESTION_START_LEDGER`     | No       | Optional start ledger when no cursor exists; must be inside RPC retention.                       |

Web (`apps/web/.env.local`, copied from `apps/web/.env.example`):

| Variable                 | Required | Description                                                                                               |
| ------------------------ | -------- | --------------------------------------------------------------------------------------------------------- |
| `API_BASE_URL`           | No       | API base URL, default `http://127.0.0.1:3001`. HTTPS required outside loopback in production.             |
| `API_ACCESS_TOKEN`       | Yes      | Must match the API token. Server-only.                                                                    |
| `DASHBOARD_PASSWORD`     | Yes      | Operator sign-in password (12–256 chars). Server-only.                                                    |
| `SESSION_SECRET`         | Yes      | 32–512 non-whitespace chars; signs the `HttpOnly` session cookie. Server-only.                            |
| `ASSET_CODE`             | No       | Optional display-only asset code (e.g. `XLM`); must be paired with `ASSET_DECIMALS`.                      |
| `ASSET_DECIMALS`         | No       | Optional display-only decimals (`0–18`, e.g. `7`). Amounts remain exact base units in storage.            |
| `DEMO_READ_ONLY_ENABLED` | No       | `false` by default. When `true`, `/demo` issues an anonymous read-only session. Enable only on demo data. |

### Docker (API + worker)

`apps/api/Dockerfile` builds one Node 26 image; `docker-compose.deploy.yml`
runs the API (`127.0.0.1:4410` → container `3001`) and the worker against a
shared SQLite volume. Create a root `.env` with the API/worker variables, make
`./data` writable by uid `1000`, then:

```bash
docker compose -f docker-compose.deploy.yml build
docker compose -f docker-compose.deploy.yml run --rm api node dist/db/migrate-cli.js
docker compose -f docker-compose.deploy.yml up -d
```

Put a TLS-terminating reverse proxy in front of `127.0.0.1:4410` for production
use, and keep all secrets in server-side environment variables. Migrations are
never run automatically by the API or worker containers.

### Verify

```bash
pnpm verify          # Prettier, ESLint, strict TypeScript, 381 JS unit tests, API + web builds
pnpm test:e2e        # 5 Playwright browser flows against a fresh seeded API + web stack
pnpm contracts:check # Rust fmt/clippy/test + Stellar CLI WASM build (needs toolchain above)
pnpm verify:all      # both JS + contract verification
```

The Playwright suite starts its own hermetic API and web servers on a temporary
SQLite database, seeds the demo workspace, and verifies login, deep-link return,
read-only demo enforcement, and the customer → invoice → destination flow.

Production-like process commands: `pnpm build`, then `pnpm start:api`,
`pnpm start:web`, `pnpm start:worker`.

## API overview

Public probes: `GET /health`, `GET /ready`.

All `/v1/*` routes require `Authorization: Bearer <API_ACCESS_TOKEN>`:

| Method & path               | Behavior                                                                                                        |
| --------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `POST /v1/customers`        | Create customer (`name`, optional unique `externalRef`)                                                         |
| `GET /v1/customers`         | List customers                                                                                                  |
| `GET /v1/customers/:id`     | Read customer                                                                                                   |
| `POST /v1/invoices`         | Create invoice (`customerId`, unique `reference`, positive `i128` `amountMinor` string)                         |
| `GET /v1/invoices`          | List invoices with derived paid/outstanding/status; optional `customerId`                                       |
| `GET /v1/invoices/:id`      | Read invoice reconciliation (`paidAmountMinor`, `outstandingAmountMinor`, `unpaid`/`partial`/`paid`/`overpaid`) |
| `POST /v1/destinations`     | Issue immutable `W...` destination for a customer and/or invoice                                                |
| `GET /v1/destinations`      | List destinations, optionally filtered by `customerId` or `invoiceId`                                           |
| `GET /v1/destinations/:id`  | Read destination                                                                                                |
| `GET /v1/payments`          | List verified payments; filters `invoiceId`, `customerId`, `destinationId`, `unmatched`, `limit`/`offset`       |
| `GET /v1/operator/overview` | Console read model: counts, exact totals, newest payments, open invoices                                        |
| `GET /v1/operator/*`        | Paginated/searchable customers, invoices, destinations, and payments with exact filtered totals                 |
| `GET /v1/status`            | Configured testnet scope and worker cursor/telemetry (read-only)                                                |

Errors use `{ "error": { "code", "message", "requestId" } }` with
`cache-control: no-store`. Issuance is off-chain only: no accounts, contracts,
or balances are created on-chain, and there is no signing or custody capability.

## Architecture

```text
Operator browser
  │ HTTPS, HttpOnly HMAC session cookie only
  ▼
apps/web — Next.js 16 operator console (server-side BFF)
  │ server-only bearer token
  ▼
apps/api — Fastify 5 API (public probes + bearer-protected /v1/*)
  │
  ├─ SQLite (WAL) via Drizzle ORM + explicit migrations
  │    customers · invoices · destinations · chain_payments · ingestion_cursors
  │
  └─ worker — Stellar testnet RPC
       getHealth → getEvents (asset SAC) → strict CAP-84 SAC transfer decode
       → getTransaction verification → idempotent payment insert → cursor/telemetry
```

| Path               | Responsibility                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------ |
| `apps/api`         | Fastify API, bearer auth, config/logging/errors, SQLite persistence, RPC ingestion worker, backup CLI  |
| `apps/web`         | Authenticated Next.js operator console, server actions, HMAC sessions, exact display math              |
| `packages/domain`  | Pure exact `uint64`/`i128` primitives and invoice-balance math; zero runtime dependencies              |
| `packages/stellar` | Only runtime home for `@stellar/stellar-sdk`: addresses, SAC event decoding, RPC client, test fixtures |
| `contracts`        | Standalone Rust/Soroban workspace; constructor-only shell used to verify the protocol-30 toolchain     |

`apps/web` never imports SQLite, Drizzle, or Stellar SDKs, and never exposes the
API token to browser code. See [docs/architecture.md](docs/architecture.md) for
CAP-84 semantics, the ingestion state machine, schema, security boundaries, and
deliberate limits.

## Security & scope

- **No custody or signing.** No private keys, seeds, transaction building,
  signing, submission, fee sponsorship, or wallet connection exists in product
  code. Payers send funds from their own wallets.
- **Secrets stay server-side.** The API token, operator password, and session
  signing secret never enter browser bundles, HTML, or cookies. Browsers receive
  only the HMAC-signed `HttpOnly`, `SameSite=Lax`, `Secure` (production)
  `muxledger_session` cookie.
- **Read-only demo sessions.** When `DEMO_READ_ONLY_ENABLED=true`, `GET /demo`
  signs a session carrying a `readOnly: true` claim. Every create/update server
  action rejects that claim, create pages redirect to list views, and mutation
  controls are hidden. The bearer token never leaves the Next.js server. Only
  enable this on deployments whose data is safe to expose publicly.
- **Exact money only.** Per-row amounts are positive `i128` canonical decimal
  strings; aggregates use `bigint`; web display formatting is string-based. No
  floating-point arithmetic is used for money.
- **Verified, idempotent ingestion.** Events and transactions are untrusted
  until verified against the configured network, contract, asset, event shape,
  transaction success, ledger, and hash. Event ID unique constraints make
  replays no-ops; retention gaps fail closed.
- **Testnet-only scope.** Deliberately not implemented: mainnet, multi-tenant
  accounts/RBAC, multiple contracts/assets, webhooks, custom contract methods,
  destination retirement or manual overrides, archival backfill, and scheduled
  backups. See [SECURITY.md](SECURITY.md) and
  [docs/architecture.md](docs/architecture.md#deliberate-limits).

For vulnerability reports, follow [SECURITY.md](SECURITY.md) — please do not
open a public issue for security issues or include secrets in reports.

## License

[MIT](LICENSE) © 2026 MuxLedger contributors.
