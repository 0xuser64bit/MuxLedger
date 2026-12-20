# Data Flows

The flows below describe the implemented system. Deferred flows are clearly
labeled and are not implemented.

## 1. API startup, authentication, and shutdown

```text
server.ts → load apps/api/.env if present
  → loadEnv(process.env) (Zod; sanitized failure exits before resources open)
  → createLogger; createDatabase (pragmas)
  → buildApp:
      bodyLimit 64 KiB; x-request-id generation
      onSend headers: nosniff, frame deny, referrer-policy, cache-control no-store on /v1
      public routes: /health, /ready
      plugin /v1:
        bearer hook → 401 envelope + WWW-Authenticate on missing/invalid token
        product routes: customers, invoices, destinations, payments/status
  → app.listen(HOST, PORT)
  → SIGINT/SIGTERM → app.close() → closes DB → server.stopped
```

- `Authorization: Bearer <API_ACCESS_TOKEN>` is compared in constant time;
  scheme is case-insensitive, whitespace in the token/header is rejected.
- Auth applies only to matched `/v1` routes in the scoped plugin; health/probes
  stay public. Unknown `/v1` paths return the global 404 envelope without
  product data. No CORS headers are enabled.
- Global error handling: `AppError` → its safe status/code/message; Fastify
  4xx errors (including 413 payload too large) → mapped generic client
  envelope; unknown errors → server-side error log plus 500 `internal_error`
  with request ID only.

## 2. Console sign-in and server-side API access

```text
Browser → GET /login (Next.js, dynamic)
  → loadOperatorEnv(): API_BASE_URL, API_ACCESS_TOKEN, DASHBOARD_PASSWORD,
    SESSION_SECRET, optional ASSET_CODE/ASSET_DECIMALS
  → if no valid session: render login story + password form
  → if session valid: redirect safeNextPath(next or /)
  → if env invalid: generic configuration notice; no form

POST /login server action (loginAction)
  → validate non-empty password
  → verifyOperatorPassword (SHA-256 digests + timingSafeEqual)
  → per-instance throttle keyed by hashed client IP (8 failures/10 min)
  → on failure: increment throttle or clear on success; safe inline error
  → on success: signSessionToken({secret, iat, exp=+12h, random jti})
  → Set-Cookie muxledger_session=<v1.payload.sig>; HttpOnly; SameSite=Lax;
    Path=/; Secure when NODE_ENV=production; Max-Age=43200
  → redirect safeNextPath(hidden next) (same-origin path only)

Console layout/page/server action
  → requireOperatorEnv(): validates env + verifies cookie HMAC/expiry, else redirect /login
  → server component/action calls API through createApiClient:
      base URL + Authorization: Bearer from server env (never browser)
      timeout/abort, cache: no-store, Zod schema validation
  → API fetch failure → safe typed error message, never raw body/details
  → logout action clears cookie and redirects /login
```

The browser never receives `API_ACCESS_TOKEN`, `DASHBOARD_PASSWORD`, or
`SESSION_SECRET`. Tokens/passwords/headers are never logged. Console pages are
dynamic and render accessible loading/empty/error states.

## 3. Customer, invoice, and destination issuance (API and console)

```text
Operator console or API client → POST /v1/customers (auth)
  → parseInput(Zod) → insert customers (unique external_ref)
  → 201 or 409 customer_exists; console revalidates and opens /customers/:id

POST /v1/invoices (auth)
  → validate UUID/reference; parsePositiveI128(amountMinor) [exact string]
  → verify customer exists
  → insert invoices (asset_contract_id from config, unique reference, FK restrict)
  → 201 raw invoice record (derived balance comes from GET /v1/invoices/:id)
  → console receives exact decimal input, converts to canonical base units,
    shows preview, calls API, revalidates, opens /invoices/:id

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
  → invoice page inline action or /destinations/new revalidates and navigates
```

Destination issuance is **off-chain only**: it creates no Stellar account,
contract storage, trustline, or on-chain balance. All route errors use the
standard envelope; validation messages never echo untrusted input.

## 4. Worker RPC ingestion, telemetry, and failure semantics

```text
worker/main.ts → config; if INGESTION_ENABLED=false:
  → startWorker without ingestion → worker.started + worker.ingestion_disabled
  → interval keepalive until SIGINT/SIGTERM → worker.stopped
if INGESTION_ENABLED=true:
  → createSorobanRpcClient(STELLAR_RPC_URL, timeout 10s)
  → startWorker with IngestionService, poll interval
  → immediate poll + sequential interval polls (never overlap)
```

Each poll (cursor row also carries last-writer telemetry):

```text
getHealth() → latestLedger, oldestLedger
  on RPC failure → update telemetry for existing cursor (failed, stable code),
                   no cursor advance; log ingestion.poll_failed; retry later
ensure cursor for stream `testnet:<assetSac>:<pooledContract>`:
  existing cursor → use it
  none + INGESTION_START_LEDGER set → must be within [oldestLedger, latestLedger]
  none + unset → initialize nextLedger = latestLedger
if nextLedger < oldestLedger:
  log ingestion.retention_gap; record failed/INGESTION_RETENTION_GAP;
  throw INGESTION_RETENTION_GAP; do not advance
safeUpper = latestLedger - INGESTION_CONFIRMATION_LAG
if safeUpper < nextLedger:
  record idle telemetry (health RPC ledgers, lastPolledAt, lastStatus=idle)
  return idle (no RPC getEvents)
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
  any error/abort during scan:
    update cursor telemetry (status=failed, stable error code, RPC ledgers,
    lastPolledAt); nextLedger unchanged; throw/log; retry next interval
  after whole scan succeeds:
    UPDATE ingestion_cursors SET next_ledger=safeUpper+1, updated_at=now,
      last_polled_at=now, last_poll_status='processed', last_poll_error_code=NULL,
      latest_ledger=..., oldest_ledger=...
    log ingestion.poll_completed counts
```

Guarantees:

- Event ID from official RPC is the idempotency key; duplicate delivery/replay
  cannot double-apply.
- Crash after inserting some payments but before cursor update is safe: replay
  inserts duplicates as no-ops, then advances.
- Verification/RPC/malformed failures leave cursor unchanged for retry; stored
  telemetry holds stable codes only (e.g. `STELLAR_RPC_ERROR`,
  `INVALID_SAC_EVENT`, `INGESTION_RETENTION_GAP`), never raw messages/payloads.
- Cursor/retention gaps and poison events fail closed rather than skipping
  ledgers or payments.
- `stop()` aborts between requests/pages/events, waits for the in-flight poll,
  closes SQLite, and logs stopped.

## 5. Reconciliation and operator reads

```text
GET /v1/status (auth)
  → load config (testnet, contract, SAC, RPC URL, ingestion enablement/interval/lag)
  → compute stream key `testnet:<assetSac>:<pooledContract>`
  → read ingestion_cursors row → cursor nextLedger/updatedAt/lastPolledAt/
    lastStatus/lastErrorCode/latestLedger/oldestLedger or null
  → never calls RPC or mutates state

Console /network and / overview ingestion card
  → summarizeIngestion(status, now):
      disabled → neutral "Ingestion disabled"
      no cursor → warn "Awaiting worker" (stale)
      lastStatus failed → danger "Ingestion halted on error" + stable code
      last report older than max(3*pollInterval, 15s) → warn "Worker may be offline"
      else ok "Listening on testnet" + behind-head wording

GET /v1/invoices/:id (auth)
  → load invoice → select attributed amounts joined via destinations.invoice_id
  → calculateInvoiceBalance(expected, paid[]) [domain bigint]
  → paidAmountMinor, outstandingAmountMinor = max(expected-paid,0), status:
    unpaid | partial | paid | overpaid

GET /v1/invoices (auth)
  → load all invoice rows (one query)
  → load all attributed amounts grouped by invoice id (one query)
  → exact balance per invoice in domain; no N+1, no SQL SUM

GET /v1/payments (auth)
  → optional Zod-validated query: invoiceId, customerId, destinationId,
    unmatched=true|false, limit (1..1000), offset (0..1,000,000; requires limit)
  → chain_payments LEFT JOIN destinations ordered by ledger, transactionIndex,
    operationIndex, eventId
  → includes unmatched (destinationId/invoiceId/customerId null) and
    customer-only (invoiceId null, customerId set) payments

GET /v1/customers and GET /v1/destinations?customerId=&invoiceId=
  → ordered records for console lists; invalid UUID filters → 400

GET /v1/operator/overview
  → counts (customers/invoices/destinations/payments/unmatched/invoice-attributed/open)
  → exact invoice expected/collected/outstanding totals (bigint + SQLite aggregate)
  → newest 5 payments and top 4 open invoices with joined customer/invoice labels

GET /v1/operator/{customers,invoices,destinations,payments}
  → Zod query: q (trimmed literal, max 100), limit 1..100 (default 25),
    offset 0..1,000,000; invoices add status; payments add attribution
  → SQL joins for customer/invoice/display labels; muxledger_contains literal
    case-folded search; newest-first ordering using read-model indexes
  → exact per-invoice balances via domain functions; q-aware counts; exact
    filtered totals (muxledger_sum_amounts aggregate or bigint reduction)
  → paginated items + total/limit/offset; invalid queries → 400 envelope

GET /v1/invoices?customerId=
  → customer-scoped invoice list for customer detail pages (invalid UUID → 400)

Console lists
  → 25-row pages from /v1/operator/*; tabs/search preserve query or reset page;
    out-of-range page redirects to last page; server totals drive summaries
  → customer received includes invoice + customer-account payments; invoice
    totals remain invoice-attributed only

Unauthenticated GET/HEAD console navigation
  → proxy verifies session token → /login?next=<safe path+query> → login
    returns to validated next path (already-authenticated login also honours next)
  → server action session expiry redirects to /login?next=<action page path>

Console display formatting
  → API amounts stay canonical base-unit strings
  → web formatAmount uses string grouping/insertion (or bigint) with optional
    ASSET_CODE/ASSET_DECIMALS; never floating-point money
  → invoice status is derived, never stored; off-chain totals are never mixed
    with the contract's on-chain pooled asset balance
```

## 6. Deployment and operations

```text
Source repo ──rsync──► Oracle VM /home/ubuntu/muxledger
  → docker compose build (apps/api/Dockerfile, Node 26 multi-stage)
  → docker compose run --rm api node dist/db/migrate-cli.js  (explicit migrations)
  → docker compose up -d  (api on 127.0.0.1:4410, worker shares ./data volume)
  → Caddy TLS terminates muxledger-api.<ip>.sslip.io → reverse_proxy 127.0.0.1:4410
  → /health and /ready reachable over HTTPS; /v1 requires bearer token

Vercel project rootDirectory=apps/web
  → server-only env: API_BASE_URL, API_ACCESS_TOKEN, DASHBOARD_PASSWORD,
    SESSION_SECRET, ASSET_CODE, ASSET_DECIMALS
  → Next.js server components/actions call the HTTPS API from Vercel
  → browser only sees rendered HTML + HttpOnly session cookie

Backup:
  → better-sqlite3 online backup API writes a consistent DB copy to a new path
  → operator copies backups off-host; never commit database/backup files
```

## Deferred flows (not implemented)

- **Webhook delivery:** no subscribers, signing secrets, retry queues, or
  outbound delivery.
- **Archival backfill / gap repair:** retention gaps fail closed; operators
  cannot yet rebuild history through an archives API or `queryEvents` beta.
- **Destination retirement/manual corrections:** destinations/payments are
  immutable; no adjustment workflow exists.
- **Mainnet/multi-asset/multi-tenant:** new ADRs, credential/tenant isolation,
  provider review, and operational controls required.
- **Scheduled off-host backups / alerting:** backup CLI is explicit; no cron,
  PagerDuty, or metrics stack is included.
