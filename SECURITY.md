# Security Policy

MuxLedger is financial reconciliation infrastructure. It never takes custody,
signs transactions, stores private keys, or submits on-chain actions. The
security invariants below are engineering requirements, not suggestions.

## Reporting a vulnerability

Please do not open a public issue for a suspected vulnerability, and never
include private keys, seed phrases, credentials, tokens, `.env` values, or
customer data in a report.

Use GitHub's private vulnerability reporting for this repository if enabled, or
contact the maintainer through a private channel they have published. Include a
minimal reproduction, affected paths, and impact. Allow time for triage before
public disclosure.

## Security-critical invariants

These rules apply to all code, documentation, tests, contracts, and CI:

1. **No floating-point money.** Financial amounts use exact integer/decimal
   representations only. Never store, transport, parse, or calculate amounts
   with IEEE-754 floating-point values.
2. **No numeric uint64 identifiers.** Arbitrary 64-bit multiplexing identifiers
   stay canonical decimal strings (`Uint64String`), never JavaScript `number`.
3. **Verify chain data.** Incoming transactions/events are untrusted until
   verified against the configured network, contract, asset, transaction
   success, and protocol/event semantics.
4. **At-least-once ingestion.** Each payment insert is keyed by the RPC event ID
   (primary key) and runs in an atomic SQLite transaction; cursor advancement is
   recorded only after a complete verified scan. Retention/cursor gaps and
   malformed matching events fail closed rather than skipping ledgers.
5. **No exposed secrets.** Never commit, log, or return private keys, seeds,
   credentials, tokens, or `.env` values. Use redaction and `.env.example`.
6. **Off-chain is not on-chain.** An attributed off-chain ledger balance is not
   the pooled on-chain asset balance. A CAP-84 `W...` address creates no
   separate on-chain balance.
7. **CAP-84 semantics.** A `W...` address is a contract ID (`C...`) plus a
   `uint64` identifier used as a destination. The SAC credits the underlying
   contract, emits the base address in the `to` topic and `to_muxed_id` in
   event data, and rejects muxed addresses in contract storage keys.

See [Architecture](docs/architecture.md) for how these invariants map to code.

## Implemented controls

- **Single-tenant bearer auth for `/v1/*`.** `API_ACCESS_TOKEN` (32–512
  non-whitespace characters) is compared by SHA-256 digest with
  `timingSafeEqual`; the `Bearer` scheme is case-insensitive; whitespace is
  rejected. Missing/invalid credentials return a safe 401 envelope with
  `WWW-Authenticate: Bearer`. Health probes stay public. There is no CORS. One
  token grants full access to one tenant; there are no user accounts or roles.
- **Server-side console session boundary (`apps/web`).** The API token,
  operator password, and `SESSION_SECRET` stay in server-only environment
  variables. Sign-in compares `DASHBOARD_PASSWORD` in constant time, throttles
  repeated failures in memory by hashed client key, and sets an HMAC-SHA256
  signed `muxledger_session` cookie (`HttpOnly`, `SameSite=Lax`, `Path=/`,
  `Secure` in production, 12-hour expiry). Post-login redirects accept only
  same-origin paths. Every console page/action re-verifies the session. All
  product API calls run server-side; tokens never appear in HTML, cookies, or
  browser bundles.
- **Optional read-only demo mode.** With `DEMO_READ_ONLY_ENABLED=true`, `GET /demo`
  issues an HMAC-signed session with a `readOnly: true` claim and redirects to
  the overview. Create/update server actions reject read-only sessions, create
  pages redirect to list views, and mutation controls are hidden. The session
  grants read access only through the server-side BFF; it does not expose the
  API bearer token. Enable only on demo deployments with non-sensitive data.
- **Hardened responses.** API `/v1` responses set `cache-control: no-store`,
  `x-content-type-options: nosniff`, `x-frame-options: DENY`, and
  `referrer-policy: no-referrer`; request bodies are capped at 64 KiB. The web
  app sets CSP framing/base/form/object restrictions, frame deny, nosniff,
  referrer, permissions, HSTS, and `noindex`.
- **Testnet-only, one-contract/one-SAC scope.** Validated with the official
  Stellar SDK. RPC URLs must be HTTPS (or loopback HTTP for local development)
  and reject embedded credentials. Production startup rejects the example
  bearer token, operator password, and session secret from `.env.example`.
- **Immutable CAP-84 destinations.** CSPRNG `uint64` identifiers, collision
  checks against existing destinations and already-ingested payments, unique
  database constraints, and no update/delete API. Issuance creates no on-chain
  accounts, trustlines, contracts, or balances.
- **Verified, idempotent ingestion.** `getEvents` is filtered to the configured
  asset SAC; SAC `transfer` events are decoded strictly; each matching
  transaction is confirmed `SUCCESS` with matching ledger and hash; event IDs
  are unique in SQLite; cursor advances only after a complete successful scan.
  Telemetry stores stable error codes only, never raw RPC payloads.
- **Exact reconciliation.** Positive `i128` canonical strings per row;
  `bigint` aggregates; invoice status is derived, never stored. Unmatched and
  customer-only payments are visible but excluded from invoice totals. Web
  display formatting uses string/`bigint` math only.
- **Explicit persistence operations.** Additive migrations run only through
  `pnpm db:migrate`/the migration CLI; server and worker never auto-migrate. An
  online SQLite backup CLI writes consistent copies to an explicit new path.
- **No custody surface.** No private keys, signing, transaction building,
  submission, or fee sponsorship exist in product code. Testnet payments for
  demos are sent from an external wallet/tool outside the repository.

## Secrets and Git practices

- `.env`, `.env.local`, other non-example environment files, local databases,
  generated build outputs, and editor/OS files are gitignored.
- Only `.env.example` and `.env.*.example` placeholders may be committed, and
  they must never contain real credentials. The public testnet contract IDs in
  `.env.example` are on-chain identifiers, not secrets.
- Never paste secrets into commits, issues, logs, prompts, or test fixtures.
  Tests use synthetic values that are obviously non-production.
- Run `gitleaks` before pushing sensitive changes when available:
  `gitleaks dir . --config .gitleaks.toml --redact --verbose`. CI also scans
  full Git history with a pinned gitleaks release.
- Do not rewrite shared history to hide a leaked credential. Rotate/revoke the
  secret first; removing a commit alone does not make it safe.
- Pull requests require review and passing CI. Do not bypass required checks.

## Supply chain

- Dependencies use exact versions and committed lockfiles (`pnpm-lock.yaml`,
  `contracts/Cargo.lock`); CI installs with frozen/locked resolution.
- pnpm install scripts are denied unless explicitly allowlisted in
  `pnpm-workspace.yaml`. Review new allowlist entries.
- GitHub Actions are pinned to full commit SHAs, use least-privilege
  `contents: read`, and do not expose repository secrets to pull requests.
- Dependabot proposes grouped weekly updates; upgrades are reviewed and
  verified like code. Protocol/SDK upgrades should be re-checked against
  official Stellar documentation and specs.

## Scope limits

The product intentionally contains **no** custody, private keys, signing,
transaction submission, fee sponsorship, multi-user accounts/RBAC, webhook
delivery, mainnet support, or custom contract methods. Adding any of these
requires explicit scope, threat modeling, tests, and security review.
