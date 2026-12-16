# Initial Product Slice Implementation Plan

Status: **Complete — initial product slice implemented and verified (2026-12-16)**
Started: 2026-12-16
Predecessor: [Foundation implementation plan](foundation-implementation-plan.md) (complete)

This plan covers the first product slice built on the verified foundation:
testnet-only, single configured contract and SAC asset, CAP-84 destination
issuance, customer/invoice attribution, verified idempotent RPC ingestion, and
exact reconciliation queries. It is NOT a multi-tenant SaaS, custodian, signer,
mainnet deployment, or webhook delivery system.

## Accepted decisions

- [ADR 0007](../decisions/0007-single-tenant-auth-network-and-custody-boundary.md):
  single-tenant bearer auth, testnet/one-contract/one-asset config, no custody.
- [ADR 0008](../decisions/0008-cap84-destination-issuance-and-attribution.md):
  immutable random CAP-84 destinations, exact `i128` base units, attribution
  schema, no destination reuse/deletion.
- [ADR 0009](../decisions/0009-verified-rpc-ingestion-and-reconciliation.md):
  official RPC `getEvents`/`getTransaction`, confirmation lag, explicit cursor,
  fail-closed verification, DB event-id idempotency, derived invoice status.

## Commit plan

| #   | Commit                                                                   | Scope                                                                                             | Status   |
| --- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- | -------- |
| 12  | `docs: define initial product scope, auth, issuance, and ingestion ADRs` | ADRs 0007–0009, product docs, this plan, context validator                                        | Complete |
| 13  | `feat(domain): add exact i128 amounts and CAP-84 address encoding`       | Exact amount/invoice-balance primitives, SDK-backed W encoding, SAC event and RPC adapters, tests | Complete |
| 14  | `feat(api): add customer, invoice, and destination persistence`          | Drizzle schema, migration, repository helpers, migration tests                                    | Complete |
| 15  | `feat(api): add authenticated issuance and attribution API`              | Config/auth, customer/invoice/destination services/routes, deterministic issuance tests, docs     | Complete |
| 16  | `feat(worker): add verified idempotent RPC ingestion`                    | Ingestion schema/migration, RPC poller, cursor/retry/idempotency tests, worker lifecycle          | Complete |
| 17  | `feat(api): add exact reconciliation queries`                            | Invoice balance responses, list/get reads, payments listing, tests                                | Complete |
| 18  | `docs: document initial product slice operations, API, and security`     | Architecture/development/README/CLAUDE/SECURITY docs aligned with implemented slice               | Complete |
| 19  | `docs: record clean-clone and live CI validation`                        | Clean-clone verification, live GitHub CI + testnet RPC probe, final handoff                       | Complete |

Every commit: format, lint, typecheck, targeted/full tests, relevant builds,
diff review, conventional commit without co-author trailers, and push to the
private `origin/main` after verification.

## Security invariants carried into product code

1. No floating-point money; exact `i128` per amount and `bigint` for sums.
2. `uint64` IDs remain canonical decimal strings; never JS `number`.
3. Every ingested event is verified before attribution; DB unique event ID is
   the idempotency boundary; cursor advances only after successful scan.
4. API token, authorization headers, and any future credentials never appear in
   logs, errors, client bundles, or Git.
5. Off-chain invoice/payment totals are never presented as on-chain pooled
   balance; `W...` destinations create no on-chain balances.
6. No custody, signing, transaction submission, or private-key handling.
7. No silent gap: retention/cursor gaps and malformed matching events fail
   closed with structured logs.

## Verification log

| Commit | Checks                                                                                                                                                                               | Result                                                                                                                                                                                                                                                 |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 12     | `pnpm verify`; context validator; local `gitleaks dir`                                                                                                                               | Passed; 121 tests unchanged; 213 context checks; no leaks                                                                                                                                                                                              |
| 13     | `pnpm verify`; red tests observed before implementation; gitleaks dir                                                                                                                | Passed; 186 tests (domain 69, stellar 51, API 51, web 15); typecheck/lint/build clean                                                                                                                                                                  |
| 14     | `pnpm verify`; `drizzle-kit check`; red schema tests before implementation; migration replay                                                                                         | Passed; 191 tests (API 56); reviewed migration creates 3 tables/10 indexes/constraints                                                                                                                                                                 |
| 15     | `pnpm verify`; bundled server smoke (migrate, auth 401, create customer/invoice/destination); gitleaks dir                                                                           | Passed; 228 tests (API 93, domain 69, stellar 51, web 15); no token in logs; no leaks                                                                                                                                                                  |
| 16     | `pnpm verify`; `drizzle-kit check`; ingestion tests with real SDK ScVal fixtures; gitleaks dir                                                                                       | Passed; 261 tests (API 126, domain 69, stellar 51, web 15); retention gap/replay/verification fail-closed covered                                                                                                                                      |
| 17     | `pnpm verify`; gitleaks dir; integration flow API issuance → fake-RPC ingestion → reconciliation reads                                                                               | Passed; 265 tests (API 130, domain 69, stellar 51, web 15); exact large values and statuses verified                                                                                                                                                   |
| 18     | `pnpm verify`; context validator; gitleaks dir                                                                                                                                       | Passed; 265 tests; 225 context checks, CLAUDE.md 137 lines, 33 Markdown files; no leaks                                                                                                                                                                |
| 19     | Clean clone of `354ad67`: frozen install, `.env.example`, env:check, migrate, verify, contracts:check, built API/worker smoke; GitHub CI `49750615559`; live testnet RPC `getHealth` | Passed; 265 JS + 1 Rust tests; product smoke 401/issuance/unpaid reconciliation/empty payments/worker SIGTERM; token absent from logs; 0 tracked modifications; CI all 3 jobs success; RPC healthy (latest 6276948, oldest 6155989, retention 120960). |

## Session handoff notes (initial product slice complete)

- Private repository: `https://github.com/0xuser64bit/MuxLedger` (`origin`,
  branch `main`). CI workflow run `49750615559` on validation commit `354ad67`
  passed all three jobs (JavaScript, contracts, secret scan). Foundation CI run
  `49745510435` also passed.
- Implementation is complete for ADRs 0007–0009. Do not add deferred features
  (webhooks, multi-tenant auth, mainnet, custom contract logic, operator
  dashboard, archival backfill/manual overrides) without explicit user scope and
  a new ADR/threat model.
- **Validation boundaries to preserve honestly:**
  - Ingestion/reconciliation tests use hermetic fake RPC clients with real SDK
    `ScVal` fixtures; the adapter's live read-only `getHealth` against
    `https://soroban-testnet.stellar.org` succeeded. No real testnet payment
    was submitted or ingested because no real deployed contract/SAC/token was
    configured and MuxLedger has no signing/funding role.
  - `.env.example` uses valid synthetic placeholder contracts/token for local
    boot and tests; production rejects them. Operators must supply real
    testnet `STELLAR_CONTRACT_ID`, `STELLAR_ASSET_CONTRACT_ID`, a random
    `API_ACCESS_TOKEN`, and only then set `INGESTION_ENABLED=true`.
  - The web app remains the foundation-status shell; product workflows are
    API-first. `API_ACCESS_TOKEN` is not available to the web app.
  - Interactive Claude Code plugin installation was not executable in this
    shell (CLI absent); config/frontmatter, context validator, and MCP handshake
    were verified. See `docs/development/local-setup.md` for per-user install.
- **Suggested next product increments (each needs scope + ADR):**
  1. Operator onboarding/runbook for real contract/SAC configuration and
     testnet end-to-end validation with an actual payer wallet/transfer.
  2. Archival backfill / retention-gap repair tooling and operator health
     visibility (without silent skipping).
  3. Authenticated product dashboard (server-side token handling, no browser
     token exposure) or read-only reporting.
  4. Webhook subscriptions/delivery with at-least-once semantics, signing,
     retries, and dead-letter handling.
  5. Only after explicit decisions: multi-tenant identity/RBAC, destination
     retirement/adjustment workflows, additional assets/contracts, mainnet
     operations, custom contract responsibilities.
- Verification entry points: `pnpm verify` (265 JS tests), `pnpm contracts:check`
  (Rust test + 499-byte constructor-only WASM), `pnpm verify:all`,
  `pnpm env:check`, `pnpm db:migrate`. Update docs/ADRs/plan in the same commit
  and keep commits free of co-author trailers unless requested.
