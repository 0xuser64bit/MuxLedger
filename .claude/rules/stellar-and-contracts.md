---
paths:
  - 'packages/stellar/**'
  - 'contracts/**'
  - 'docs/decisions/0004-stellar-integration-and-cap84.md'
  - 'docs/decisions/0005-soroban-contract-workspace.md'
---

# Stellar and Contract Rules

- Verify protocol, SDK, RPC, and contract behavior against official sources
  before relying on it: the `stellar-docs` MCP
  (`https://developers.stellar.org/mcp`), CAP/SEP specs in
  `stellar/stellar-protocol`, official SDK release notes, and current package
  metadata. The Stellar Dev skill can lag protocol versions; when it conflicts
  with official docs or releases, official sources win. Never invent behavior.
- Current verified baseline: Stellar Protocol 30 (Bell), CAP-84 implemented,
  JavaScript SDK 17.5.0, Rust 1.99.1, soroban-sdk 30.0.0, Stellar CLI 30.1.0.
  Initial product scope is testnet, one contract, one asset.
- All backend imports of `@stellar/stellar-sdk` belong in `packages/stellar`.
  Validate addresses with official SDK APIs (`Address`, strkey checks,
  `extractBaseAddress`); never classify by prefix slicing or hand-roll strkey
  decoding.
- CAP-84 facts to preserve: a `W...` address encodes a 32-byte contract ID plus
  an 8-byte big-endian identifier; the identifier is a `uint64` and must stay a
  canonical decimal string / `Uint64String` in application code. SAC `transfer`
  accepts a `MuxedAddress` as `to`, credits the underlying `C...` contract, puts
  the base address in the `to` topic, and carries `to_muxed_id` in event data.
  Muxed addresses are rejected in contract data storage keys.
- Wrap SDK errors in safe adapter errors. Do not echo untrusted input or
  signing material into errors/logs, and never log private keys or secret seeds.
- Ingestion/RPC code must verify chain data, model at-least-once delivery, and
  decode XDR/ScVal with official SDK types—not string matching. No custody,
  transaction signing/submission, or key handling exists in product code. Live
  testnet transfers for demo verification were signed outside the repository.
- Contracts are `#![no_std]`, target `wasm32v1-none`, and must be built with
  `stellar contract build` (never direct `cargo build` for the deployable Wasm).
  Keep `soroban-sdk` and Stellar CLI major versions aligned with the target
  protocol. Run `cargo fmt --all --check`, `cargo clippy --workspace
--all-targets -- -D warnings`, and `cargo test --workspace` before committing.
- The contract crate remains a constructor-only shell. Do not add product
  contract methods, storage, events, or authorization logic without explicit
  design, threat model, security review, and an ADR.
