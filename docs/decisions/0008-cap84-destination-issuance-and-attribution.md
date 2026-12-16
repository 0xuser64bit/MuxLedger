# ADR 0008: CAP-84 Destination Issuance, Exact Amounts, and Attribution Schema

- Status: Accepted
- Date: 2026-12-16

## Context

The initial product slice must let an operator create customers and invoices,
issue CAP-84 `W...` destinations tied to them, and later attach verified
incoming SAC payments for reconciliation. The data model must make unsafe
representations impossible: no floating-point money, no JavaScript `number` for
64-bit identifiers, no destination reuse, and no conflation of off-chain
balances with the pooled on-chain balance.

Official behavior checked against the Stellar documentation MCP and CAP-84:

- A `W...` strkey payload is the 32-byte contract ID followed by the 8-byte
  big-endian `uint64` multiplexing identifier.
- The SAC `transfer` event identifies the underlying `C...` contract and carries
  the identifier in event data as `to_muxed_id`. Muxed addresses are prohibited
  as contract storage keys.
- SAC transfer amounts are `i128` values in the asset's integer base units.

## Decision

### Destination issuance

- A destination is an immutable off-chain record containing:
  - internal UUID (`id`), configured `contract_id`, canonical decimal
    `muxed_id`, canonical `W...` `address`, required owning `customer_id`,
    optional `invoice_id`, and `created_at`.
- `muxed_id` is generated from 8 cryptographically secure random bytes
  (`crypto.randomBytes(8).readBigUInt64BE()`), formatted as a canonical decimal
  string through the domain `uint64` parser. It is never generated from or
  converted to a JavaScript `number`.
- Collisions are handled by retrying up to 5 times. Before accepting an ID, the
  service checks both existing destinations and already-ingested chain payments
  for that `(contract_id, muxed_id)`; the database also enforces uniqueness on
  `(contract_id, muxed_id)` and `address`. Exhausted retries fail closed.
- The address is produced only through the official SDK adapter
  (`encodeMuxedContractAddress`) after validating the contract address. Destinations
  are never deleted, edited, or reissued: no ID reuse, no address mutation.
- At least one of customer or invoice is required. A destination linked to an
  invoice inherits that invoice's customer; if a customer ID is also supplied it
  must match. A destination for a customer only is valid.
- Destinations exist off-chain only. Issuance does not deploy or register
  anything on Stellar and creates no separate on-chain balance.

### Customers, invoices, and exact amounts

- `customers`: UUID, display name, optional unique external reference, UTC
  ISO-8601 creation timestamp.
- `invoices`: UUID, required owning customer, globally unique reference,
  configured `asset_contract_id`, positive integer `amount_minor` stored as
  canonical decimal `TEXT` in the SAC's base units, and creation timestamp.
- `amountMinor` is an exact positive signed 128-bit integer serialized as a
  canonical decimal string (no leading zeros, no sign, no fraction). Domain
  validation bounds it to `1..170141183460469231731687303715884105727`.
- Invoice paid/outstanding totals may exceed `i128` when summed across multiple
  payments; aggregation uses `bigint` and formats a canonical non-negative
  decimal string. No floating point is used anywhere.
- Invoice reconciliation status is derived from verified attributed payments,
  not stored as mutable business state:
  - `unpaid`: no verified value attributed;
  - `partial`: `0 < paid < expected`;
  - `paid`: `paid == expected`;
  - `overpaid`: `paid > expected`;
  - `outstandingAmountMinor = max(expected - paid, 0)`.
- The configured asset is the single supported asset. Every invoice stores the
  SAC address active at creation; every destination and payment stores the
  contract and asset it belongs to.
- Off-chain invoice/payment records are explicitly attributed ledger records,
  never an on-chain balance. The pooled contract's on-chain balance includes
  funds for unknown, inactive, or non-MuxLedger transfers and must be queried
  separately when needed.

### Persistence and API surface

- SQLite tables: `customers`, `invoices`, `destinations` in the first product
  migration; `chain_payments` and `ingestion_cursors` in the ingestion
  migration (ADR 0009).
- Foreign keys restrict deleting referenced customers/invoices. Destinations
  have no delete/update endpoint.
- API creation endpoints:
  - `POST /v1/customers`
  - `POST /v1/invoices`
  - `POST /v1/destinations`
- Read endpoints return canonical strings and exact totals; response field names
  use `amountMinor`/`paidAmountMinor`/`outstandingAmountMinor` and
  `assetContractId` to keep units/assets explicit.
- Duplicate external references/references/invoice references map to HTTP 409
  with stable error codes. Invalid UUIDs, amounts, or associations map to safe
  4xx envelopes without echoing untrusted values.

## Consequences

- Random identifiers are unguessable and avoid leaking issuance volume/order;
  database uniqueness and retry make collisions harmless. Tests inject the ID
  generator to deterministically exercise collision retry.
- Immutable destinations preserve attribution history. Correcting a mistaken
  association requires a future explicit audit/adjustment design, not an update.
- Amount arithmetic stays exact, but callers must format/display base units
  using asset metadata not stored in MuxLedger yet. No decimal UI conversion is
  added in this slice.
- Changing the configured contract/asset requires updating environment
  configuration and restarting. Existing rows retain their recorded IDs.
- IDs are UUID v4 strings generated by the application; SQLite has no native
  UUID type.

## Alternatives considered

- **Sequential or timestamp-based muxed IDs:** rejected; leaks volume/order and
  needs sequence coordination. Random uint64 with uniqueness is simpler.
- **Derive ID by hashing customer/invoice:** rejected; collisions and coupling
  make re-issuance/rotation hard.
- **Use JavaScript `number` for IDs/amounts:** rejected; violates precision
  invariants.
- **Store amounts as `REAL` or decimal strings with fractions:** rejected for
  the database boundary; SAC amounts are integers, and decimal UI formatting is
  a presentation concern.
- **Store invoice status as a mutable column:** rejected initially; derived
  status prevents drift from payment rows. If workflow states are added later,
  they require an event/state-machine design.
- **Destination lifecycle/retirement now:** deferred; immutable issuance is the
  smallest safe model. Adding retirement needs an explicit policy for payments
  that continue arriving at retired addresses.
