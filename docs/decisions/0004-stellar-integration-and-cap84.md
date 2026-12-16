# ADR 0004: Stellar Integration Boundary and CAP-84 Strategy

- Status: Accepted
- Date: 2026-12-16
- Verified versions: @stellar/stellar-sdk 17.5.0 (published 2026-12-02)

## Context

MuxLedger's product is built on Stellar CAP-84 muxed contract addresses. Before
writing any integration code, the team verified Protocol 30 behavior against
official sources (checked 2026-12-16):

- CAP-84 ("Muxed Contract Addresses") is implemented in Protocol 30 (Bell,
  mainnet November 2026). It adds `SC_ADDRESS_TYPE_MUXED_CONTRACT` containing a
  32-byte contract ID and a `uint64` identifier.
- A muxed contract address encodes as a `W...` strkey whose 40-byte payload is
  the contract ID followed by the 8-byte big-endian identifier. `M...` muxed
  accounts are a separate type.
- The SAC `transfer` function accepts a `MuxedAddress` for `to` (plain address,
  `M...`, or `W...`). The asset moves to the underlying `C...` contract; the
  identifier changes nothing on the ledger.
- The SAC emits the underlying contract address in the `to` topic and carries
  the identifier in event data as `to_muxed_id` (`SCV_U64`). For reserve/issuer
  edges, `mint` keeps the identifier while `burn` drops it; integrators should
  use CAP-67 unified events conventions.
- Muxed addresses (including `W...`) are prohibited in contract data storage
  keys. A contract that needs both parts must store them separately.
- The JavaScript SDK first parses `W...` in v17.3.0. v16.4.0 decodes Protocol
  30 XDR but `Address` rejects `W...`. `encodeMuxedContractAddress(contractId,
id)` accepts the identifier as a decimal string, not a number.
- Contract events must be fetched/verified via Stellar RPC/soroban-rpc, which
  retains a bounded ledger window; durable cursor/backfill design is deferred.

Official sources:

- [CAP-84 specification](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md)
- [Stellar docs: Sending to a muxed contract address](https://developers.stellar.org/docs/build/guides/transactions/send-and-receive-c-accounts)
- [Stellar docs: Stellar Asset Contract, sending to a muxed address](https://developers.stellar.org/docs/tokens/stellar-asset-contract)
- [Stellar docs: Software versions / Protocol 30](https://developers.stellar.org/docs/networks/software-versions)
- [Stellar Dev Skill](https://github.com/stellar/stellar-dev-skill) (used as
  guidance; protocol 30 details reverified against the official docs and CAP)

## Decision

- **Network scope:** Stellar testnet only for the initial product. No mainnet
  network configuration, multi-network abstraction, or provider failover in the
  foundation.
- **Address handling:** all Stellar addresses are validated with the official
  SDK (`Address`, strkey checks, `extractBaseAddress`). Never classify or split
  addresses by string prefix. `packages/stellar` is the only backend package
  importing `@stellar/stellar-sdk`.
- **CAP-84 adapter primitive:** the foundation exposes a narrow
  `parseStellarAddress` function that returns canonical address, base address,
  and kind, plus a domain-validated `muxedId` for `W...` addresses. Invalid
  input raises a safe `StellarAddressError` without leaking raw input into logs
  by default.
- **Identifier safety:** `Uint64String` (canonical decimal, no leading zeros,
  range `0..18446744073709551615`) is defined in `packages/domain` and used for
  multiplexing identifiers. Stellar SDK APIs that need a `bigint` may produce
  one only inside the adapter for immediate conversion to a decimal string.
  JavaScript `number` is never used for arbitrary `uint64` identifiers.
- **No invented wrapper protocol:** MuxLedger plans to issue `W...` destinations
  pointing at the configured contract; it does not invent a replacement token or
  address format. Whether a custom contract is required is deferred (ADR 0005).
- **Future ingestion constraints:** events are untrusted external input until
  verified against configured network/contract/asset and transaction success.
  Processing is designed for at-least-once delivery with idempotent persistence.
  Event decoding uses official SDK/XDR types, never ad hoc string searches.
- **No live integration in the foundation:** no RPC calls, transaction
  submission, key handling, or event processing. SDK usage is limited to
  address parsing and tests.

## Consequences

- Using SDK 17.5.0 prevents the subtle failure of older SDKs that reject valid
  `W...` addresses (17.0–17.2) or decode XDR but reject `Address` (16.4).
- SDK error messages may contain user-supplied address strings; adapters wrap
  them so request/error logs do not accidentally persist untrusted or sensitive
  input.
- Upgrading the Stellar SDK major version requires re-verifying CAP-84 behavior,
  XDR semantics, RPC methods, and Node engine support. Track updates through
  dependency PRs and the official Stellar documentation MCP.
- Protocol 30 testnet/mainnet differences are not abstracted away; testnet is
  the only supported target until an explicit ADR broadens scope.

## Alternatives considered

- **Hand-written strkey/base32 parsing:** rejected; duplicates security-critical
  validation and risks checksum/version errors.
- **Older SDK (16.x/17.2 or earlier):** rejected; rejects valid `W...` addresses.
- **Adopting `bigint` everywhere for identifiers:** rejected as the primary
  representation. `bigint` is safe for arithmetic, but canonical decimal strings
  are stable across JSON, HTTP, logs, and SQLite text columns and match the
  SDK's string-based encoding API. `bigint` stays an implementation detail.
- **Using JavaScript `number` for identifiers in the typical range:** rejected;
  it creates a latent precision bug above `Number.MAX_SAFE_INTEGER` and violates
  the invariant even if current IDs are small.
- **Building custom on-chain event wrappers or address formats:** rejected;
  undermines interoperability and CAP-84/CAP-67 unified event semantics.
- **Mainnet-first development:** rejected; unnecessary risk while product
  behavior is being designed.
