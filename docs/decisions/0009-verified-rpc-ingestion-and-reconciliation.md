# ADR 0009: Verified, Idempotent RPC Ingestion and Payment Reconciliation

- Status: Accepted
- Date: 2026-12-16
- Official reference check: 2026-12-16 (Stellar documentation MCP, CAP-84,
  SEP-41, `@stellar/stellar-sdk` 17.5.0)

## Context

The worker must eventually detect incoming payments to issued CAP-84
destinations and attach them to the off-chain ledger without trusting arbitrary
event payloads or double-applying an event. The default `stellar-rpc` `getEvents`
method is the production-supported API (the newer `queryEvents` is beta and only
on archival RPC nodes). Official documentation states:

- `getEvents` retains a bounded ledger window (stock default 120,960 ledgers,
  roughly 7 days); `getHealth` reports `latestLedger` and `oldestLedger`.
- Clients must deduplicate events using the event's unique `id` field.
- Events are returned in ledger order with `ledger`, `txHash`, `id`, `contractId`,
  decoded `topic[]` and `value`, with `startLedger`/`endLedger` range mode or
  opaque `cursor` pagination mode (not both).
- `getTransaction` returns `SUCCESS`, `FAILED`, or `NOT_FOUND`; successful
  responses include the ledger that included the transaction.
- Current SAC event documentation: SAC `transfer` events carry topics
  `[transfer, from, to, sep0011_asset]` (the asset identifier is an extra final
  topic); a muxed destination carries data map `{amount: i128,
to_muxed_id: u64}`, while a plain destination keeps data `amount: i128`.
- CAP-84 itself documents the first three semantic topics and notes `to` is the
  non-muxed contract address. The adapter accepts the three-topic CAP-84 form
  and the documented four-topic SAC form (with a string final asset topic).

## Decision

### RPC boundary

- All SDK imports remain inside `packages/stellar`. It exposes:
  - `createSorobanRpcClient({ rpcUrl, timeoutMs })` wrapping `rpc.Server` with a
    bounded request timeout and HTTP only for loopback development URLs;
  - normalized `getHealth`, `getEvents`, and `getTransaction` methods;
  - `parseSacTransferEvent(event, { assetContractId, destinationContractId })`,
    which classifies emitted events and strictly decodes matching transfers.
- Ingestion uses `getEvents` with a contract filter
  `{ type: 'contract', contractIds: [assetContractId] }`, `limit: 100`, and
  explicit ledger range mode (`startLedger`, `endLedger = safeUpper + 1`).
  Additional pages use only the returned opaque cursor plus the same filters,
  and stop after all events within `safeUpper` have been consumed. A page/repeat
  guard prevents unbounded loops.
- `getHealth` is consulted for cursor initialization and retention checks.

### Cursor, finality, and gap policy

- `ingestion_cursors` has one row per stream key
  (`testnet:<assetContractId>:<contractId>`), storing `next_ledger` (integer)
  and `updated_at`. The range `[next_ledger, safeUpper]` is inclusive; the RPC
  `endLedger` is exclusive.
- Stellar closed ledgers are consensus-final, but a configurable confirmation
  lag (`INGESTION_CONFIRMATION_LAG`, default `1`, range `0..100`) ensures the
  worker only scans ledgers at least that many behind the RPC's `latestLedger`.
  This avoids acting on an RPC node whose view has not caught up.
- If no cursor exists:
  - with `INGESTION_START_LEDGER` set, validate it lies within the currently
    retained `[oldestLedger, latestLedger]` window and start there;
  - otherwise start at the current `latestLedger` so ingestion captures the
    latest closed ledger and every subsequent ledger without requiring a
    historical backfill. Payments in earlier ledgers are explicitly out of
    scope for that initial cursor.
- On every poll, if `next_ledger < oldestLedger` from the RPC, ingestion **fails
  closed** with a retention-gap error and does not advance the cursor. An
  operator must restore an RPC/history source and choose a backfill strategy;
  silently skipping ledgers is not allowed.
- `INGESTION_ENABLED` defaults to `false`. When enabled, the worker polls
  sequentially at `INGESTION_POLL_INTERVAL_MS` (default 5000, range
  1000..300000), never overlapping polls, and stops checking between pages,
  events, and on shutdown.

### Event verification (fail closed)

For every event returned by the asset-contract filter:

1. Ignore non-`contract` events, events for another contract, non-`transfer`
   events, transfers to a different destination contract, and plain transfers
   (no `to_muxed_id`). These do not affect virtual destinations.
2. Ignore events explicitly marked `inSuccessfulContractCall === false` (older
   RPCs); if the field is absent, continue.
3. Decode the exact `ScVal` shapes with the SDK:
   - topic 0 is symbol `transfer`;
   - topic 1 is an address (canonicalized by SDK);
   - topic 2 is the configured destination contract address (`C...`);
   - optional topic 3 is a string (SAC SEP-11 asset identifier);
   - value is a map containing symbol key `amount` with `i128` value greater
     than zero, and symbol key `to_muxed_id` with `u64` value.
   - Extra map keys are ignored per SEP-41 event guidance. Duplicate required
     keys or wrong ScVal types are rejected. Amounts/IDs pass through the domain
     `i128`/`uint64` parsers; no JS number conversion occurs.
4. Call `getTransaction(txHash)` and require `status === 'SUCCESS'`, matching
   transaction hash, and `ledger === event.ledger`. `NOT_FOUND`, RPC errors, or
   mismatches abort the scan without advancing the cursor so the range is
   retried. `FAILED` transactions are ignored (not applied).
5. Any malformed matching transfer event from the configured SAC is an error
   that aborts scanning rather than being silently skipped.

The configured RPC is the trusted data-availability source, but its responses
are treated as untrusted input until these consistency and format checks pass.

### Idempotent persistence and attribution

- `chain_payments` stores each verified event once keyed by primary key
  `event_id` (official RPC unique event ID). Fields: `contract_id`,
  `asset_contract_id`, `muxed_id`, nullable `destination_id` foreign key,
  `from_address`, exact `amount_minor` TEXT, `tx_hash`, `ledger`,
  `transaction_index`, `operation_index`, `event_ledger_closed_at`, and
  `ingested_at`. Indexes support lookup by destination/muxed ID.
- Each event insertion runs in a SQLite transaction: look up the destination by
  `(contract_id, muxed_id)` (active destinations are immutable, so this is
  stable), insert the payment with `ON CONFLICT(event_id) DO NOTHING`, and
  report whether a row was inserted. A duplicate delivery therefore has no
  effect and is safe to replay.
- Unmatched payments are still recorded with `destination_id = NULL`; they do
  not disappear and can be inspected. A destination issuance retries if its
  generated ID collides with any recorded payment.
- The cursor advances to `safeUpper + 1` only after every page/event in the
  range has been processed successfully. A crash mid-range can leave some
  payments inserted while the cursor is unchanged; replay re-inserts them as
  no-ops and then advances. A crash before commit rolls back that event.
- Worker logs structured summaries (`ingestion.poll_started`,
  `ingestion.poll_completed`, `ingestion.event_ignored`,
  `ingestion.event_ingested`, `ingestion.event_duplicate`,
  `ingestion.poll_failed`) with IDs/counts, never raw payload dumps or secrets.
- Poll state is per stream; `stop()` aborts between requests and waits for the
  in-flight poll to settle before closing the database.

### Reconciliation

- Verified payments are attributed through immutable destinations to invoices.
- `GET /v1/invoices/:id` and `GET /v1/invoices` compute `paidAmountMinor`,
  `outstandingAmountMinor`, and status (`unpaid`, `partial`, `paid`, `overpaid`)
  from stored exact amounts using domain integer functions.
- `GET /v1/payments` exposes verified payments, including unmatched ones and
  attribution identifiers, ordered by ledger/transaction/operation/event ID.
- Reconciliation never writes to Stellar, never marks an invoice paid from an
  unverified event, and never treats off-chain totals as the pooled on-chain
  contract balance.

### Deferred

- Mainnet RPC providers, archival backfill tooling for gaps, and the beta
  `queryEvents` API.
- Webhook delivery, financial ledger journals/accounting entries, reversals or
  manual matching workflows, destination retirement, and multi-asset support.
- Transaction-meta cross-checking beyond `getTransaction` success/ledger
  verification and the event field validation above is a candidate hardening
  step once real testnet fixtures are captured; it requires careful XDR/event
  indexing work and tests.

## Consequences

- The worker is safe to restart and can process overlapping retries without
  double-counting because the event ID is the idempotency key and the database
  enforces it.
- A poison/malformed matching event halts cursor progress for the stream until
  fixed or explicitly handled. This is preferred over silently losing or
  mis-attributing funds; future tooling may add quarantine/operator override
  with audit records.
- `getEvents` is retained for roughly 7 days; a worker outage longer than the
  RPC window creates a retention gap that deliberately fails closed. Backfill
  from archival sources is not yet implemented.
- The service relies on the configured RPC accurately serving the Stellar
  network identified by `testnet`; RPC URL misconfiguration is an operational
  risk mitigated by network scope, HTTPS/loopback rules, and contract filters.
- No custom Soroban contract is needed for this slice; the existing pooled
  contract and SAC behavior are sufficient. The contract shell remains unchanged.

## Alternatives considered

- **Horizon or custom indexer:** rejected for the initial slice; Stellar RPC is
  the supported path for contract events and CAP-84 data.
- **Beta `queryEvents`:** rejected until generally available on standard RPC
  nodes.
- **Trusting `getEvents` without `getTransaction`:** rejected; every matching
  event is checked for transaction success and ledger consistency.
- **Processing events in the API request path or on startup:** rejected;
  ingestion belongs in the separate worker with explicit enablement.
- **Storing only raw XDR and reconciling later:** rejected for the first slice;
  decoded verified fields with unique event IDs are simpler and auditable.
- **Auto-initializing at `oldestLedger`:** rejected; it could unexpectedly pull
  several days of history and makes startup behavior unpredictable. Operators
  can set an explicit start ledger when backfill is desired.
- **Advancing cursors past failures:** rejected; fail closed and surface logs.
