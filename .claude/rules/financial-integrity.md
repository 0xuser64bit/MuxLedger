---
paths:
  - 'packages/domain/**'
  - 'packages/stellar/**'
  - 'apps/api/src/**/*.ts'
  - 'apps/api/test/**/*.ts'
  - 'apps/api/drizzle/**'
  - 'contracts/**/*.rs'
---

# Financial and Identifier Integrity

These are correctness requirements, not style preferences.

- Never use floating-point types or arithmetic for financial amounts. Use exact
  integers (`bigint`/`i128`/`u128`) or canonical decimal strings. Do not use
  `parseFloat`, `Number(...)`, unary `+`, `Math.round`, or `toFixed` on amounts
  or identifiers.
- Never convert an arbitrary `uint64` multiplexing identifier to a JavaScript
  `number`. Use `Uint64String` from `@muxledger/domain` at trust boundaries and
  canonical decimal strings in storage, HTTP, logs, and tests. `bigint` is only
  an adapter implementation detail.
- Do not create branded types with bare `as` casts outside the validating
  constructor. Do not bypass runtime validation because TypeScript types say a
  value is safe.
- Validate at every boundary: HTTP input, environment variables, database
  rows, Stellar SDK values, and decoded chain/event data. Reject leading zeros,
  signs, whitespace, fractions, overflow, and non-string identifiers unless a
  specific normalization contract explicitly allows them.
- Test boundary values explicitly: `0`, `7`, `18446744073709551615`, and
  `18446744073709551616` for `uint64`; exact integer limits for amounts.
- Never conflate an off-chain attributed balance with the pooled on-chain asset
  balance. Naming and API responses must make the distinction unambiguous.
- Treat transaction/event data as untrusted until verified. Design processing
  for at-least-once delivery; idempotency keys and ledger effects must be
  committed atomically with database uniqueness constraints.
- Never log secrets, private keys, signing material, raw authorization headers,
  or full untrusted input payloads. Wrap third-party errors so sensitive values
  are not echoed by default.
