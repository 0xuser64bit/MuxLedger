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
   `API_ACCESS_TOKEN`; the console adds only one operator password and stateless
   signed session cookie. No registration, roles, RBAC, or tenant isolation.
4. **Webhook delivery.** No outbound event notifications, subscriber secrets,
   retry workers, or dead-letter queues.
5. **Multi-operator or workflow-approval console features.** The authenticated
   operator console is implemented; user administration, approval chains,
   manual overrides, exports, and reporting suites are not.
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

## Production console increment non-goals

ADR 0010 accepts a single-operator console session model; it must not grow into
multi-user identity, roles, or tenant isolation. In particular, the console is
not:

1. **A multi-user account system.** There is no registration, password reset,
   OAuth, per-user session store, RBAC, or tenant boundary. One operator
   password and one API token govern one deployment.
2. **A token-exposing browser app.** The API bearer token never enters HTML,
   browser storage, cookies, or client bundles. The session cookie proves
   operator sign-in; it is not the API credential.
3. **A custody or signing surface.** No wallet connection, key handling, or
   transaction submission is added for UI convenience.
4. **A manual ledger editor.** Payments and destinations stay immutable; the
   console does not reassign attribution, delete destinations, or force invoice
   status.
5. **A scheduler or backup service.** Backups are explicit operator commands;
   no cron service is included.

## Later product scope (requires explicit planning)

- multi-tenant identity, role separation, API-key lifecycle, per-session
  revocation, and audit trails;
- webhook subscriptions and reliable at-least-once delivery;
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
