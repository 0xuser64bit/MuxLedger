# Initial Product Slice Implementation Plan

Status: **In progress — implementation complete; documentation and final validation pending**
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
| 19  | `docs: record clean-clone and live CI validation`                        | Clean-clone verification, live GitHub CI + testnet RPC probe, final handoff                       | Planned  |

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

| Commit | Checks                                                                                                     | Result                                                                                                            |
| ------ | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 12     | `pnpm verify`; context validator; local `gitleaks dir`                                                     | Passed; 121 tests unchanged; 213 context checks; no leaks                                                         |
| 13     | `pnpm verify`; red tests observed before implementation; gitleaks dir                                      | Passed; 186 tests (domain 69, stellar 51, API 51, web 15); typecheck/lint/build clean                             |
| 14     | `pnpm verify`; `drizzle-kit check`; red schema tests before implementation; migration replay               | Passed; 191 tests (API 56); reviewed migration creates 3 tables/10 indexes/constraints                            |
| 15     | `pnpm verify`; bundled server smoke (migrate, auth 401, create customer/invoice/destination); gitleaks dir | Passed; 228 tests (API 93, domain 69, stellar 51, web 15); no token in logs; no leaks                             |
| 16     | `pnpm verify`; `drizzle-kit check`; ingestion tests with real SDK ScVal fixtures; gitleaks dir             | Passed; 261 tests (API 126, domain 69, stellar 51, web 15); retention gap/replay/verification fail-closed covered |
| 17     | `pnpm verify`; gitleaks dir; integration flow API issuance → fake-RPC ingestion → reconciliation reads     | Passed; 265 tests (API 130, domain 69, stellar 51, web 15); exact large values and statuses verified              |
| 18     | `pnpm verify`; context validator; gitleaks dir                                                             | Passed; 265 tests; 225 context checks, CLAUDE.md 137 lines, 33 Markdown files; no leaks                           |

## Session handoff notes

- Foundation CI run `49745510435` on GitHub concluded **success** (all three
  jobs: JS, contracts, secret scan).
- Follow ADR 0007/0008/0009. Do not add signal processing, webhooks, key
  handling, or mainnet flags in this slice.
- Keep the persistent plan current in each product commit.
