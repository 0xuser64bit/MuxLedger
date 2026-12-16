# Non-Goals

Non-goals are deliberate boundaries. Some apply to the current foundation; others
are durable product exclusions that require a new, explicit decision to revisit.

## Foundation non-goals (current work)

The foundation must not implement or pretend to implement:

1. **Payment functionality.** No transaction building, signing, submission,
   payment initiation, or payment processing.
2. **Virtual-account product features.** No destination issuance API, customer or
   invoice lifecycle, attribution workflow, or balance ledger.
3. **Reconciliation functionality.** No matching engine, settlement state
   machine, reports, or exports.
4. **Live Stellar integration.** No RPC polling, event ingestion, indexing,
   retries against testnet, or chain verification pipeline. SDK usage is limited
   to verified adapter primitives and tests.
5. **Authentication and authorization.** No login, sessions, API keys, RBAC,
   tenant isolation, or user management.
6. **Custody and key management.** No wallet connection, private-key handling,
   signer storage, hardware security modules, or transaction signing.
7. **Webhook delivery.** No outbound event delivery, retry queues, or
   subscriber management.
8. **Production infrastructure.** No paid services, hosted databases, deployed
   environments, or cloud provisioning. Only local development and GitHub
   Actions CI belong to the foundation.
9. **Premature abstractions.** No microservices, message broker, cache, job
   scheduler, repository framework, or extra shared package without a concrete
   consumer and decision record.
10. **Fake completeness.** Placeholder routes, tables, and contract methods
    should not mimic unbuilt product features. Health endpoints, a contract
    toolchain shell, and empty migration infrastructure are the only scaffolds.

## Initial product non-goals (planned scope)

The first product iteration will also exclude:

- Stellar mainnet or multiple networks.
- Multiple contracts, multiple assets, or dynamic asset onboarding.
- Support for classic `G...`/`M...` payment destinations; initial scope is
  CAP-84 `W...` destinations.
- Issuing an asset, managing trustlines, or acting as a Stellar anchor.
- Real-time streaming dashboards, analytics warehouses, or accounting-grade
  general ledger reporting.
- Fiat on/off-ramps, bank integrations, or cross-chain bridging.

## Durable product exclusions

These are not merely "later"; changing them would alter the product's risk
profile or identity and requires an explicit ADR and security review:

- **Not a custodian.** MuxLedger does not take custody of user funds or manage
  signing keys for the pooled contract.
- **Not an on-chain balance system per destination.** A `W...` address never
  creates a separate on-chain balance. MuxLedger's off-chain ledger must never
  be described or used as the authoritative on-chain asset balance.
- **Not floating-point money.** No financial amount may be stored, transported,
  or calculated with IEEE-754 floating-point values in application code.
- **Not unsafe identifier handling.** No arbitrary 64-bit multiplexing
  identifier may be converted to a JavaScript `number`.
- **Not a protocol replacement.** MuxLedger consumes Stellar/CAP-84 behavior
  and does not invent incompatible address formats, memo schemes, or wrapper
  tokens.
- **Not a trust-without-verification indexer.** Incoming events and
  transactions are never applied to the ledger solely because a stream or RPC
  response delivered them.
- **Not a secret-leaking system.** Private keys, credentials, and tokens are
  never committed, logged, returned in errors, or exposed through public client
  environment variables.
