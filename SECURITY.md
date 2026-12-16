# Security Policy

MuxLedger is financial infrastructure in foundation form. Security
invariants are treated as engineering requirements, not suggestions.

## Reporting a vulnerability

Do not open a public issue for a suspected vulnerability and do not include
private keys, seed phrases, credentials, or customer data in any report.

Use GitHub's private vulnerability reporting for this repository if it is
enabled, or contact the repository maintainers through a private channel they
have published. Include a minimal reproduction, affected paths/versions, and
impact. Allow maintainers time to triage before public disclosure.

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
4. **At-least-once ingestion.** Future event processing must be idempotent and
   persist its deduplication record and ledger effect atomically using database
   constraints.
5. **No exposed secrets.** Never commit, log, or return private keys, seeds,
   credentials, tokens, or `.env` values. Use redaction and `.env.example`.
6. **Off-chain is not on-chain.** An attributed off-chain ledger balance is not
   the pooled on-chain asset balance. A CAP-84 `W...` address creates no
   separate on-chain balance.
7. **CAP-84 semantics.** A `W...` address is a contract ID (`C...`) plus a
   `uint64` identifier used as a destination. The SAC credits the underlying
   contract, emits the base address in the `to` topic and `to_muxed_id` in event
   data, and rejects muxed addresses in contract storage keys.

Detailed rationale lives in [Architecture Decision Records](docs/decisions/README.md),
the [product non-goals](docs/product/non-goals.md), and the path-scoped rules
under `.claude/rules/`.

## Current scope and implemented controls

The engineering foundation, initial product slice, and production console
increment (ADR 0010) are implemented. The deployed product includes:

- **Single-tenant bearer auth** for `/v1/*`: required `API_ACCESS_TOKEN`
  (32–512 non-whitespace chars), SHA-256 + `timingSafeEqual` comparison,
  case-insensitive `Bearer` scheme, safe 401 envelope + `WWW-Authenticate`,
  no token/header logging, no CORS. Production rejects the example token and
  example contract addresses. One token grants full access to this single
  tenant; there are no user accounts, roles, or tenant isolation.
- **Statement console session boundary** (`apps/web`): the API token, operator
  password, and `SESSION_SECRET` stay server-side in validated environment
  variables. Browser sign-in compares `DASHBOARD_PASSWORD` in constant time,
  throttles repeated failures in memory per instance using hashed client keys,
  and sets an HMAC-SHA256 signed `muxledger_session` cookie
  (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in production, 12-hour
  expiry). Post-login redirects accept only same-origin paths. Every console
  page and server action re-verifies the session. Production rejects example
  web secrets and non-loopback HTTP API URLs. All product API calls run
  server-side; tokens never appear in HTML, cookies, or browser bundles.
- **Hardened web/API responses:** API `/v1` responses set
  `cache-control: no-store`, `nosniff`, frame deny, and no-referrer headers;
  request bodies are capped at 64 KiB. The web app sets CSP
  frame/base/form/object restrictions, frame deny, nosniff, referrer,
  permissions, and HSTS headers and is marked `noindex`.
- **Testnet-only, one-contract/one-SAC scope** validated through the official
  SDK; RPC URLs must be HTTPS or loopback HTTP and cannot embed credentials.
- **Immutable CAP-84 destination issuance** with CSPRNG `uint64` decimal IDs,
  retry against destination and ingested-payment collisions, unique DB
  constraints, no update/delete API, no on-chain deployment or balances.
- **Verified ingestion** from official Stellar RPC `getEvents`/`getTransaction`:
  asset-contract filter, strict CAP-84 SAC transfer decoding, confirmation lag,
  explicit cursor, retention-gap fail-closed policy, successful transaction and
  ledger/hash consistency checks, DB-enforced event-ID idempotency, atomic
  payment insert, cursor advance only after complete successful scans, and
  last-writer telemetry storing stable error codes only.
- **Exact reconciliation** using positive `i128` canonical strings per row and
  `bigint` aggregates; invoice status is derived, never stored; unmatched and
  customer-only payments are visible but excluded from invoice totals. Web
  display formatting uses string-based exact math with optional display-only
  asset metadata.
- **Explicit persistence operations:** additive migrations run only through
  `db:migrate`/the migration CLI; an online SQLite backup CLI writes consistent
  copies to a new path.
- **Deployment isolation:** API/worker run on the Oracle VM behind Caddy TLS
  with the API bound to loopback `127.0.0.1:4410`; the web console runs on
  Vercel with server-only environment variables. Secrets exist only in ignored
  `.env` files and platform environment configuration.

The product intentionally contains **no** custody, private keys, signing,
transaction submission, fee sponsorship, multi-user accounts/RBAC, webhook
delivery, mainnet support, or custom contract methods. Anything that adds these
needs explicit scope, an ADR, threat modeling, tests, and security review.

## Secrets and safe Git practices

- `.env`, `.env.local`, other non-example `.env.*` files, local databases,
  generated build artifacts, and `.claude/settings.local.json` are gitignored.
- Only `.env.example` / `.env.*.example` placeholders may be committed, and they
  must never contain real credentials.
- Never paste secrets into commits, issues, logs, prompts, Claude context, or
  test fixtures. Tests use synthetic values that are obviously non-production.
- Run `gitleaks` locally before pushing sensitive changes when available:
  `gitleaks dir . --config .gitleaks.toml --redact --verbose`.
- CI scans full Git history with pinned gitleaks OSS in the `secrets` job.
- Inspect staged diffs (`git diff --cached`) before every commit. Do not commit
  generated databases, build output, `.env` files, private keys, or unrelated
  local changes.
- Do not force-push shared branches or rewrite history to hide leaked
  credentials. If a real secret was exposed, revoke/rotate it first and follow
  incident handling; removing a commit alone does not make a leaked secret
  safe.
- Pull requests require review and passing CI. Do not bypass required checks or
  use `git push --force` without explicit maintainer coordination.

## AI-assisted development guardrails

Claude Code is the primary engineering agent. `.claude/settings.json` enables
official Superpowers, Security Guidance, Context7, TypeScript/Rust language
servers, and the official Stellar Dev plugin. It also denies `Read` access to
common local secret files (`Read(./.env)`, `.env.local`, private keys, secrets
directories) and asks before `git push`.

Project MCP configuration (`.mcp.json`) contains only the official, read-only,
keyless Stellar Developer Docs server at `https://developers.stellar.org/mcp`.
Never add credentials to committed MCP or plugin configuration. Claude Code
permission denies are best-effort guardrails, not an operating-system sandbox;
never rely on them as the only protection for real production secrets.

## Supply chain and dependencies

- Dependencies use exact versions in manifests and committed lockfiles
  (`pnpm-lock.yaml`, `contracts/Cargo.lock`); CI installs with frozen/locked
  resolution.
- pnpm install scripts are denied unless explicitly allowlisted in
  `pnpm-workspace.yaml` (`esbuild`, `better-sqlite3`). Review new allowlist
  entries.
- GitHub Actions are pinned to full commit SHAs, use least-privilege
  `contents: read`, and do not expose repository secrets to pull requests.
- Dependabot proposes grouped weekly updates; dependency upgrades are reviewed
  and verified like code. Protocol/SDK upgrades require re-checking official
  Stellar documentation and ADRs.
- Do not add paid services, hosted databases, or third-party infrastructure
  without an explicit architecture decision.
