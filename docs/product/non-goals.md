# Non-Goals

Non-goals are deliberate boundaries. Some apply to the initial product slice;
others are durable product exclusions that require a new, explicit ADR and
security review to revisit.

## Initial product slice non-goals (current work)

The current slice must not implement or pretend to implement:

1. **Payment initiation or signing.** No transaction building, signing,
   submission, fee sponsorship, or wallet connection.
2. **Custody or key management.** No private keys, seed phrases, hardware
   signers, key derivation, or secret storage for on-chain accounts.
3. **Multi-user/multi-tenant auth.** One deployment serves one operator with one
   `API_ACCESS_TOKEN`. No registration, login, sessions, roles, RBAC, or tenant
   isolation.
4. **Webhook delivery.** No outbound event notifications, subscriber secrets,
   retry workers, or dead-letter queues.
5. **Operator dashboard workflows.** The web app remains a foundation-status
   shell; product workflows are API-first until a focused UI design exists.
6. **Mainnet or multi-asset operation.** Testnet, one configured pooled contract,
   and one configured SAC asset only.
7. **Custom contract functionality.** No pooled-contract methods, storage,
   authorization, upgrade, or event logic are added; the Rust crate remains a
   toolchain shell unless an ADR later justifies contract code.
8. **Archival backfill or retail accounting UI.** No historical RPC backfill,
   accounting-grade general ledger, exports, or reporting suite.
9. **Manual reconciliation overrides.** No API to edit verified payments,
   reassign attribution, or delete destinations. Payments are immutable records.
10. **Fake completeness.** Placeholder routes, tables, jobs, or contract methods
    must not imply unbuilt capabilities.

## Later product scope (requires explicit planning)

- multi-tenant identity, role separation, API-key lifecycle, and audit trails;
- webhook subscriptions and reliable at-least-once delivery;
- operator dashboard for issuance, payments, and reconciliation;
- destination retirement/replacement policy and operator adjustments with audit;
- archival backfill/rebuild after RPC retention gaps;
- additional assets/contracts and mainnet operations.

## Durable product exclusions

These are not merely "later"; changing them would alter the product's risk
profile or identity:

- **Not a custodian.** MuxLedger does not take custody of funds or manage signing
  keys for the pooled contract.
- **Not an on-chain balance system per destination.** A `W...` address never
  creates a separate on-chain balance. MuxLedger's off-chain ledger must never be
  described or used as the authoritative on-chain asset balance.
- **Not floating-point money.** No financial amount may be stored, transported,
  or calculated with IEEE-754 floating-point values in application code.
- **Not unsafe identifier handling.** No arbitrary 64-bit multiplexing
  identifier may be converted to a JavaScript `number`.
- **Not a protocol replacement.** MuxLedger consumes Stellar/CAP-84 behavior
  and does not invent incompatible address formats, memo schemes, or wrapper
  tokens.
- **Not a trust-without-verification indexer.** Incoming events and transactions
  are never applied solely because an RPC response delivered them. Successful
  transaction/ledger verification, configured contract/asset checks, event shape
  validation, and idempotent database writes are required.
- **Not an auto-skipping gap handler.** Cursor retention gaps and malformed
  matching events fail closed rather than silently skipping ledgers or payments.
- **Not a secret-leaking system.** Private keys, credentials, and tokens are
  never committed, logged, returned in errors, or exposed through public client
  environment variables.
