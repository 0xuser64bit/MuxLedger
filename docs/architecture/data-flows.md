# Data Flows

The flows below describe the implemented initial product slice. Deferred flows
are clearly labeled and are not implemented.

## 1. API startup, authentication, and shutdown

```text
server.ts → load apps/api/.env if present
  → loadEnv(process.env) (Zod; sanitized failure exits before resources open)
  → createLogger; createDatabase (pragmas)
  → buildApp:
      global hooks: x-request-id, close DB on Close, error/not-found envelopes
      public routes: /health, /ready
      plugin /v1:
        bearer hook → 401 envelope + WWW-Authenticate on missing/invalid token
        product routes: customers, invoices/destinations, reconciliation reads
  → app.listen(HOST, PORT)
  → SIGINT/SIGTERM → app.close() → closes DB → server.stopped
```

- `Authorization: Bearer <API_ACCESS_TOKEN>` is compared in constant time;
  scheme is case-insensitive, whitespace in the token/header is rejected.
- Auth applies only to matched `/v1` routes in the scoped plugin; health/probes
  stay public. Unknown `/v1` paths return the global 404 envelope without
  product data. No CORS headers are enabled.
- Global error handling: `AppError` → its safe status/code/message; Fastify
  4xx errors → mapped generic client envelope; unknown errors → server-side
  error log plus 500 `internal_error` with request ID only.

## 2. Customer, invoice, and destination issuance

```text
Operator/API client → POST /v1/customers (auth)
  → parseInput(Zod) → insert customers (unique external_ref)
  → 201 or 409 customer_exists

POST /v1/invoices (auth)
  → validate UUID/reference; parsePositiveI128(amountMinor) [exact string]
  → verify customer exists
  → insert invoices (asset_contract_id from config, unique reference, FK restrict)
  → 201 or 4xx

POST /v1/destinations (auth)
  → validate at least customerId or invoiceId
  → if invoice: load invoice → derive customer; reject mismatched supplied customer
    else: verify customer exists
  → for up to 5 attempts:
      generate CSPRNG uint64 decimal muxed_id (never JS number)
      check destinations(contract_id, muxed_id)
      check chain_payments(contract_id, muxed_id) (already-ingested ID guard)
      format canonical W... via SDK adapter
      insert destination (unique address / unique contract+muxed_id / FK restrict)
      on unique constraint collision → retry
  → exhausted attempts → safe 500 destination_allocation_failed
  → 201 immutable destination record
```

Destination issuance is **off-chain only**: it creates no Stellar account,
contract storage, trustline, or on-chain balance. All route errors use the
standard envelope; validation messages never echo untrusted input.

## 3. Worker RPC ingestion (verified, idempotent)

```text
worker/main.ts → config; if INGESTION_ENABLED=false:
  → startWorker without ingestion → worker.started + worker.ingestion_disabled
  → interval keepalive until SIGINT/SIGTERM → worker.stopped
if INGESTION_ENABLED=true:
  → createSorobanRpcClient(STELLAR_RPC_URL, timeout 10s)
  → startWorker with IngestionService, poll interval
  → immediate poll + sequential interval polls (never overlap)
```

Each poll:

```text
getHealth() → latestLedger, oldestLedger
ensure cursor for stream `testnet:<assetSac>:<pooledContract>`:
  existing cursor → use it
  none + INGESTION_START_LEDGER set → must be within [oldestLedger, latestLedger]
  none + unset → initialize nextLedger = latestLedger
if nextLedger < oldestLedger:
  log ingestion.retention_gap; throw INGESTION_RETENTION_GAP; do not advance
safeUpper = latestLedger - INGESTION_CONFIRMATION_LAG
if safeUpper < nextLedger → idle (no RPC getEvents)
else scan [nextLedger, safeUpper] inclusive with limit=100:
  getEvents({contractIds:[assetSac], startLedger: nextLedger,
             endLedger: safeUpper+1, limit})
  subsequent pages: getEvents({contractIds:[assetSac], cursor, limit})
  stop when page shorter than limit, repeated/missing cursor (error), or
  next event ledger > safeUpper
  for each event with ledger in range:
    parseSacTransferEvent(event, {assetSac, pooledContract})
      ignored outcomes (non-contract, other contract, unsuccessful flag,
      non-transfer, other destination, plain transfer/no id) → count ignored
      matching transfer → strict ScVal parsing (amount i128>0, to_muxed_id u64)
        malformed → SacEventError → abort scan, cursor unchanged
    getTransaction(txHash):
      FAILED → count ignored, do not apply
      NOT_FOUND/RPC error → abort scan, cursor unchanged
      SUCCESS must match event ledger + tx hash else abort scan
    SQLite transaction:
      find destination by (contractId, muxedId) (nullable attribution)
      INSERT chain_payments ... ON CONFLICT(event_id) DO NOTHING
      changes>0 → inserted (+unmatched if no destination); else duplicate
  after whole scan succeeds:
    UPDATE ingestion_cursors SET next_ledger = safeUpper+1
    log ingestion.poll_completed counts
```

Guarantees:

- Event ID from official RPC (`TOID-eventIndex`) is the idempotency key;
  duplicate delivery/replay cannot double-apply.
- Crash after inserting some payments but before cursor update is safe:
  replay inserts duplicates as no-ops, then advances.
- Verification/RPC/malformed failures leave cursor unchanged for retry; logs
  identify the failing poll (`ingestion.poll_failed`) without untrusted payloads.
- Cursor/retention gaps and poison events fail closed rather than skipping
  ledgers or payments.
- `stop()` aborts between requests/pages/events, waits for the in-flight poll,
  closes SQLite, and logs stopped.

## 4. Reconciliation reads

```text
GET /v1/invoices/:id or GET /v1/invoices (auth)
  → load invoice(s)
  → for each invoice:
      select amount_minor from chain_payments
        INNER JOIN destinations ON chain_payments.destination_id = destinations.id
        WHERE destinations.invoice_id = invoice.id
      calculateInvoiceBalance(expected, paid[]) [domain bigint]
      → paidAmountMinor, outstandingAmountMinor = max(expected-paid,0), status:
        unpaid | partial | paid | overpaid
  → 404 invoice_not_found / 400 validation_error as applicable

GET /v1/payments (auth)
  → chain_payments LEFT JOIN destinations
  → ordered by ledger, transactionIndex, operationIndex, eventId
  → includes unmatched (destinationId/invoiceId/customerId null) and
    customer-only (invoiceId null, customerId set) payments
```

Invoice status is derived, never stored; off-chain totals are never mixed with
the contract's on-chain pooled asset balance. Unmatched payments remain visible
but do not affect any invoice.

## 5. Dashboard reachability

The Next.js page stays a dynamic foundation-status shell. Server-side code
validates `API_BASE_URL`, fetches public `GET /health` with a 1.5s timeout and
`no-store`, validates the response envelope, and renders reachable/unreachable
with no raw errors. No token, database, or chain adapter is used by the web app.
There are no product dashboard workflows yet.

## 6. Contract toolchain verification

`contracts/` is unchanged from the foundation: `cargo fmt`, `clippy`, native
`cargo test` with snapshot, and `stellar contract build` (CLI 30.1.0) producing
the 499-byte constructor-only WASM. No custom contract participates in the
initial product flows.

## Deferred flows (not implemented)

- **Webhook delivery:** no subscribers, signing secrets, retry queues, or
  outbound delivery.
- **Archival backfill / gap repair:** retention gaps fail closed; operators
  cannot yet rebuild history through an archives API or `queryEvents` beta.
- **Destination retirement/manual corrections:** destinations/payments are
  immutable; no adjustment workflow exists.
- **Mainnet/multi-asset/multi-tenant:** new ADRs, credential/tenant isolation,
  provider review, and operational controls required.
- **Operator dashboard product UI:** API-first initial slice; future UI must use
  the authenticated API without exposing credentials to browser code.
