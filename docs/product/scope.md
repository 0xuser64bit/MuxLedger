# Scope

The engineering foundation is complete. The repository is now building the
**initial product slice** on top of it. This document separates that accepted
slice from later scope and durable exclusions.

## Initial product slice (accepted; implementation in progress)

The first product iteration is intentionally narrow:

| Dimension         | Initial slice                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------- |
| Deployment model  | Single-tenant instance, one operator bearer token in a server environment variable                              |
| Network           | Stellar testnet only (`STELLAR_NETWORK=testnet`)                                                                |
| Contract          | One configured pooled contract (`C...`) that receives the supported asset                                       |
| Asset             | One configured Stellar Asset Contract (`C...`) and its base units                                               |
| Address type      | CAP-84 muxed contract addresses (`W...`)                                                                        |
| Issuance          | Operator API to create customers, invoices, and immutable virtual destinations                                  |
| Attribution       | Destination → customer/invoice association; invoices store exact expected amounts                               |
| Chain integration | Worker polls official Stellar RPC `getEvents`; confirms matching transactions with `getTransaction`             |
| Persistence       | Off-chain SQLite ledger with canonical identifiers, exact integer amounts, unique event IDs, explicit migration |
| Reconciliation    | Derived invoice paid/outstanding totals and `unpaid`/`partial`/`paid`/`overpaid` status from verified payments  |
| Custody           | None: no keys, signing, transaction submission, fee sponsorship, or custody                                     |
| Surface           | Authenticated HTTP API (`/v1`) and unauthenticated health/readiness probes                                      |

### Product questions answered by this slice

- Which contract, asset, and network are in scope?
- Which immutable `W...` destination was issued, and which customer/invoice
  does it belong to?
- Did a verified successful on-chain transaction emit a SAC `transfer` to the
  configured contract carrying the expected `to_muxed_id` and positive amount?
- Has that event already been recorded? (Enforced by the database event ID
  uniqueness and atomic insert.)
- What exact amount has been attributed to an invoice, and what remains
  outstanding? (Derived from verified payment rows, never floats.)

### Explicitly out of scope for this slice

- multi-user accounts, roles, sessions, OAuth, or multi-tenant isolation;
- mainnet, multiple contracts, multiple assets, or dynamic asset onboarding;
- webhook delivery or outbound subscriber notifications;
- operator dashboard workflows beyond the foundation status shell (API-first);
- payment initiation, wallet integration, signing, custody, or key management;
- custom Soroban contract logic; the contract shell stays a toolchain probe;
- archival backfill for RPC retention gaps, transaction reversal workflows,
  manual matching/correction UI, destination retirement, and accounting-grade
  general ledger/reporting;
- real-time streaming subscriptions/WebSockets, analytics warehouses, fiat
  rails, or cross-chain integration.

## Completed foundation scope

The foundation remains in the repository and is continuously verified:

- pnpm monorepo, strict TypeScript, ESLint, Prettier, Vitest, tsup, and Next.js.
- Fastify API with validated configuration, structured redacted logging,
  centralized errors, health/readiness, graceful shutdown, and SQLite/Drizzle
  with explicit migrations.
- Separate worker process with lifecycle management and SIGINT/SIGTERM handling.
- Pure domain identifier primitives and the Stellar SDK adapter boundary.
- Standalone Rust/Soroban toolchain workspace with a minimal contract shell.
- AI-native Claude Code context, rules, read-only reviewers, project migration
  skill, plugin settings, Stellar Docs MCP, and context validator.
- GitHub Actions CI, dependency updates, and secret scanning.

See [Non-goals](non-goals.md) for durable exclusions.
