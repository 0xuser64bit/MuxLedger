# ADR 0011: Operator Read Model, Pagination, and Navigation Performance

- Status: Accepted
- Date: 2026-12-20

## Context

The console previously fetched complete `/v1` collections for every list and
joined them in server components. With 6,000 verified payments, `/payments`
rendered a 30.5 MB document, `/destinations` 5.5 MB, and invoices 4.2 MB;
`apps/web` also downloaded all payments and invoices on overview. Every Next.js
`<Link>` eagerly prefetched full dynamic routes (calling the API on page load),
and the route-level `loading.tsx` fallback hit React's 300 ms Suspense
fallback throttle on every non-prefetched client transition.

Additional audits found customer-account payments missing from customer
"Received" totals, lost unauthenticated deep links, stale form errors, focus
and accessible-name defects, long-string horizontal overflow, invalid UUID
routes showing retry panels, and client read timeouts not covering response
bodies.

## Decision

### Backend operator read model

- Add bearer-protected read-only endpoints under `/v1/operator`:
  `overview`, `customers`, `invoices`, `destinations`, and `payments`.
  Existing `/v1` resource endpoints and response shapes remain compatible;
  `GET /v1/invoices` gains an optional `customerId` filter for detail pages.
- List views accept `limit` (default 25, max 100), `offset` (0–1,000,000), and
  a trimmed literal `q` search (max 100 chars). Invoices add `status`; payments
  add `attribution=invoice|customer|unmatched` and return newest-first.
  Responses include the page items, total/limit/offset, q-aware per-tab/type
  counts, and exact filtered totals where applicable. Items include joined
  display labels (`customerName`, `invoiceReference`).
- Search is case-insensitive (Unicode-aware via a SQLite scalar helper) and
  treats `%`/`_` literally. Exact amount aggregation uses a SQLite aggregate
  helper (`muxledger_sum_amounts`) returning canonical decimal strings, with
  balance derivation through domain functions (`calculateInvoiceBalance`,
  new `calculateInvoiceBalanceFromPaidTotal`). No floating-point arithmetic is
  introduced.
- Customer received totals include both invoice-attributed and customer-account
  payments. Overview invoice totals remain explicitly invoice-attributed, and
  its caption reports the invoice-attributed payment count.
- Migration `0004_operator_read_model_indexes` adds additive ordering indexes
  for customers/invoices/destinations (`created_at, id`) and payments
  (`ledger, transaction_index, operation_index, event_id`).

### Console integration and navigation

- Console lists use the operator views with 25-row pagination, server-side
  search/filtering, count-aware tabs, and out-of-range page normalization.
  Overview uses `/v1/operator/overview` plus `/v1/status`; customer detail
  fetches only that customer's invoices. Destinations show 25 rows per page
  rather than unbounded cards.
- Internal links use a small client wrapper that disables automatic prefetch
  (`prefetch={false}`) and announces pending navigations with `useLinkStatus`.
  The route-group `loading.tsx` skeleton is removed so the previous view stays
  visible until the RSC response commits instead of triggering React's 300 ms
  Suspense fallback throttle. Sidebar links show a pending indicator.
- `proxy.ts` guards console GET/HEAD routes, verifies the session token, and
  redirects unauthenticated navigation to `/login?next=<path>`; login honours
  a validated `next`, including for already-authenticated visitors. Server
  actions pass their page path to `requireOperatorEnv` for session-expiry
  redirects. `safeNextPath` rejects `/login` paths.
- Forms clear edited-field errors and server messages as fields change, move
  focus on login failure, and stabilize button/copy widths with label stacks.
  The mobile drawer traps Tab, hides the duplicate header toggle, and restores
  focus on Escape/close/scrim. Invalid UUID detail routes render the in-shell 404. External links keep visible text in their accessible names. Long
  strings wrap on lists/details/mobile. `formatRelativeTime` no longer emits
  `0m ago`.
- The server-side API client keeps its abort timeout active through body
  parsing; stalled bodies map to timeout errors. Stellar RPC event mapping
  wraps malformed contract wrappers/getters in safe `StellarRpcError`s.
  Ingestion fails closed with `INGESTION_CURSOR_AHEAD` when a stored cursor is
  more than one ledger ahead of RPC latest (a one-ledger delta remains a normal
  zero-lag idle state).

## Consequences

- With 6,000 payments: `/payments` HTML fell from 30.5 MB to ~151 KB (25 rows);
  `/operator/payments?limit=25` returns ~16 KB instead of a ~4.05 MB legacy
  list. Full page loads make ~17 browser requests and zero automatic prefetch
  renders; client navigation dropped from ~315 ms (300 ms Suspense throttle)
  to ~65 ms locally.
- Pages never load complete histories into browser HTML or server joins for
  navigation; legacy endpoints remain available for API consumers. Substring
  search still scans rows (no wildcard index), acceptable for the single-tenant
  SQLite scale and bounded by pagination.
- Removal of `loading.tsx` means slow client navigations retain the current
  view with pending link feedback rather than flashing a skeleton; full page
  loads still render server-side immediately.
- SQLite helper functions are registered on every connection; they are not
  persisted schema objects. Search semantics remain literal and exact; money
  remains exact strings/bigint throughout.

## Alternatives considered

- **Client-side pagination over complete API payloads:** rejected; server and
  network still transfer full tables and render/serialize them.
- **Changing existing `/v1` list response shapes:** rejected to keep external
  API consumers compatible; `/v1/operator` views provide the console read model.
- **Storing invoice status or SQL numeric sums:** rejected; derived exact
  balances and bigint decimal aggregation preserve financial invariants.
- **Keeping eager prefetch + loading skeleton:** rejected; measured 20–60
  redundant RSC prefetch renders per page and a 300 ms fallback throttle.
- **Adding a paging/loading framework or dependency:** rejected; small local
  helpers, pagination component, and `useLinkStatus` cover the need.
