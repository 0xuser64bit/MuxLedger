# Architecture

MuxLedger is a small, server-rendered TypeScript monolith with one Rust/Soroban
toolchain workspace. It is built around a single invariant: **verified on-chain
payment events are the source of truth for money movement, while off-chain
records provide attribution and exact accounting.**

## System at a glance

```text
Operator browser
  │ HTTPS, HttpOnly HMAC session cookie only
  ▼
apps/web — Next.js 16 App Router operator console (server-side BFF)
  │ server-only bearer token over HTTPS
  ▼
apps/api — Fastify 5 API (public /health + /ready; bearer-protected /v1/*)
  │
  ├─ SQLite (WAL) via Drizzle ORM + explicit migrations
  │    customers · invoices · destinations · chain_payments · ingestion_cursors
  │
  └─ worker — polls official Stellar testnet RPC
       getHealth → getEvents (asset SAC) → parse CAP-84 SAC transfer
       → getTransaction verification → idempotent payment insert → cursor/telemetry
```

The workspace boundaries are intentional:

| Path               | Responsibility                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------- |
| `apps/api`         | Fastify API, bearer auth, validated config/logging/errors, SQLite persistence, RPC ingestion worker, CLIs     |
| `apps/web`         | Authenticated operator console, server actions, HMAC sessions, server-only API client, exact display math     |
| `packages/domain`  | Pure exact `uint64`/`i128` primitives and invoice-balance math. Zero runtime dependencies.                    |
| `packages/stellar` | The only runtime home for `@stellar/stellar-sdk`: address validation/encoding, SAC event decoding, RPC client |
| `contracts`        | Standalone Rust/Soroban toolchain shell; no custom contract methods are needed for the product flow           |

`apps/web` never imports SQLite, Drizzle, or Stellar SDKs, and never exposes the
API token to browser code. Only `packages/stellar` imports `@stellar/stellar-sdk`
in runtime code.

## CAP-84: one pooled contract, many destinations

A CAP-84 muxed contract address (`W...`) encodes a contract ID (`C...`) together
with a `uint64` multiplexing identifier. A business can hand out a unique
destination to every customer or invoice while all assets still land in one
pooled contract:

```text
Payer sends asset to W... (pooled contract C... + muxed id 1234)
  │
  ▼
Stellar Asset Contract (SAC) credits the base C... contract balance
  │
  ▼
SAC emits a contract event:
  topics: [ "transfer", from, C..., "native" ]
  data:   { amount: i128 > 0, to_muxed_id: u64 1234 }
  │
  ▼
MuxLedger worker verifies the event and its transaction, then attributes
the payment to the destination whose (contractId, muxedId) matches.
```

Key protocol rules enforced in code:

- A `W...` address is **not** a separate on-chain account or contract, and it
  has no separate on-chain balance. Every `W...` destination shares the pooled
  contract's balance.
- The SAC reports the base contract in the event `to` topic and the
  multiplexing identifier as `to_muxed_id` in the event data map.
- Muxed addresses are valid payment destinations, not contract storage keys.
- Arbitrary `uint64` identifiers are stored and transported as canonical
  decimal strings (`Uint64String`), never as JavaScript `number`.
- Amounts are positive signed 128-bit integers in asset base units, stored as
  canonical decimal strings and summed with `bigint`. No floating-point money
  exists anywhere in the codebase.

## Verified, idempotent ingestion

Only the worker talks to Stellar RPC, and only when `INGESTION_ENABLED=true`.

1. `getHealth()` establishes `latestLedger` and the RPC retention window.
2. The cursor (`nextLedger`) is initialized from `INGESTION_START_LEDGER` or the
   current `latestLedger`. A cursor older than `oldestLedger` fails closed with
   `INGESTION_RETENTION_GAP`.
3. The worker scans `[nextLedger, latestLedger - confirmationLag]` with
   `getEvents` filtered to the configured asset SAC contract. Subsequent pages
   use the opaque RPC cursor; repeated/missing cursors abort the scan.
4. Events are decoded strictly by `parseSacTransferEvent`:
   - unrelated events/contracts/non-transfers/plain transfers are ignored;
   - a matching transfer requires a positive `i128` `amount` and a `u64`
     `to_muxed_id`; malformed matching events fail closed.
5. Each matching event's transaction is verified with `getTransaction(txHash)`.
   It must be `SUCCESS` and match the event's ledger and hash. Failed
   transactions are ignored; unverified/mismatched transactions fail closed.
6. Payments are inserted in a SQLite transaction keyed by the RPC event ID
   (`PRIMARY KEY`). Replays are no-ops via `ON CONFLICT DO NOTHING`; the
   destination lookup by `(contractId, muxedId)` is nullable, so unmatched
   payments are preserved rather than dropped.
7. Only after the entire scan succeeds does the cursor advance to
   `safeUpper + 1`, together with last-poll telemetry. Any RPC, decoding, or
   verification error leaves the cursor unchanged and records a stable error
   code for retry. Failed polls before cursor initialization still persist a
   telemetry row with `next_ledger = NULL`, so operators see the failure in
   status reads instead of an indefinite "awaiting worker" state. No ledgers or
   payments are silently skipped.

`GET /v1/status` and the console `/network` page expose the configured testnet
scope and the worker's last report. Telemetry stores stable codes only — never
raw RPC payloads or error messages.

## Off-chain data model

```text
customers (id, name, external_ref, created_at)
  └─< invoices (id, customer_id, reference, asset_contract_id, amount_minor, created_at)
        └─< destinations (id, contract_id, muxed_id, address, customer_id, invoice_id, created_at)
              └─< chain_payments (event_id PK, contract_id, asset_contract_id, muxed_id,
                                   destination_id?, from_address, amount_minor, tx_hash,
                                   ledger, transaction_index, operation_index,
                                   event_ledger_closed_at, ingested_at)

ingestion_cursors (stream_key PK, next_ledger, updated_at, last_polled_at,
                   last_poll_status, last_poll_error_code, latest_ledger, oldest_ledger)
```

- Destinations are immutable and issued off-chain only. Issuance generates a
  CSPRNG `uint64` identifier, checks for collisions against destinations and
  already-ingested payments, and formats the `W...` address with the official
  SDK. No accounts, trustlines, contracts, or balances are created on-chain.
- Payments are append-only. There is no API to edit or delete a payment or
  reassign attribution.
- Invoice status (`unpaid`, `partial`, `paid`, `overpaid`) is derived from
  verified payments attributed through destinations — never stored, never
  computed from floating point.
- A payment whose destination is missing is **unmatched**. A payment attributed
  to a customer-account destination (no invoice) is **customer-only**. Neither
  changes invoice totals, and both remain visible on the Payments and Overview
  views.

## API and console surface

- Public probes: `GET /health`, `GET /ready`.
- Authenticated `/v1/*` (single-tenant bearer token):
  - customers: create/list/read
  - invoices: create/list/read with exact derived balances
  - destinations: issue/list/read (immutable `W...` addresses)
  - payments: filtered list (`invoiceId`, `customerId`, `destinationId`,
    `unmatched`, `limit`/`offset`)
  - operator read model: paginated/searchable `/v1/operator/overview`,
    `/customers`, `/invoices`, `/destinations`, `/payments` with joined labels
    and exact filtered totals
  - status: `GET /v1/status` configured scope + worker cursor telemetry
- Console routes: `/login`, `/` (overview), `/invoices`, `/invoices/new`,
  `/invoices/:id`, `/customers`, `/customers/new`, `/customers/:id`,
  `/destinations`, `/destinations/new`, `/destinations/:id`, `/payments`,
  `/network`.
- Optional `GET /demo`: when `DEMO_READ_ONLY_ENABLED=true`, signs an anonymous
  read-only session (`readOnly: true`) and redirects to `/`. All create/update
  actions reject read-only sessions and mutation UI is hidden.

All route errors use:

```json
{
  "error": { "code": "validation_error", "message": "Request validation failed", "requestId": "…" }
}
```

## Security boundaries

- **Secrets stay server-side.** The API bearer token, operator password, and
  `SESSION_SECRET` live in server environment variables. The browser only holds
  an HMAC-SHA256 signed `muxledger_session` cookie (`HttpOnly`,
  `SameSite=Lax`, `Secure` in production, 12-hour expiry). Console pages and
  server actions call the API server-side. A session signed with
  `readOnly: true` (from optional `/demo`) is denied all mutations.
- **Bearer auth** compares SHA-256 digests with `timingSafeEqual`; the scheme
  is case-insensitive `Bearer`; whitespace is rejected; 401 responses carry
  `WWW-Authenticate: Bearer` and `cache-control: no-store`. Auth is scoped to
  `/v1`.
- **Headers and limits.** API responses set `x-content-type-options`,
  `x-frame-options: DENY`, `referrer-policy`, and `cache-control: no-store` on
  `/v1`; request bodies are capped at 64 KiB. The web app sets CSP, frame deny,
  nosniff, referrer, permissions, HSTS, and `noindex`.
- **No custody or signing.** MuxLedger never creates or stores private keys,
  seeds, or wallet credentials, and never builds, signs, sponsors, or submits
  transactions. Payers send funds to issued destinations with their own wallet.
- **Testnet only.** `STELLAR_NETWORK` accepts only `testnet`; RPC URLs must be
  HTTPS (or loopback HTTP for local development) without embedded credentials.
- **Explicit migrations.** Migrations are committed SQL files applied only by
  `pnpm db:migrate`/the migration CLI; neither server nor worker auto-migrates.
  An online SQLite backup CLI creates consistent backups at an explicit path.
- **Production guards.** Production startup rejects the example bearer token,
  example password, and example session secret from `.env.example`.

## Deliberate limits

The product is a focused testnet reconciliation slice. Not implemented, by
design: multi-user accounts/RBAC/tenant isolation, mainnet or multi-asset
operation, custody/signing/transaction submission, webhook delivery, custom
contract methods, destination retirement or manual adjustments, archival
backfill/gap repair, scheduled backups, and accounting general-ledger/reporting
suites. See [SECURITY.md](../SECURITY.md) for the full security policy.

## Toolchain versions

Node.js 26 LTS, pnpm 12.18.0, TypeScript 6.0.3, Next.js 16.5.3, React 19.3.1,
Fastify 5.12.10, Drizzle ORM 0.45.4 with `better-sqlite3` 13.2.0,
`@stellar/stellar-sdk` 17.5.0, Rust 1.99.1, `soroban-sdk` 30.0.0, Stellar CLI
30.1.0. Exact versions are pinned in `package.json`, `pnpm-lock.yaml`, and
`contracts/Cargo.lock`. Browser flows are tested with Playwright 1.66.1.
