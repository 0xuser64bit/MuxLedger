# Product Overview

## What MuxLedger is

MuxLedger is Stellar-native virtual-account reconciliation infrastructure. It
lets a business hand out many virtual payment destinations that all resolve to
one on-chain contract, attribute incoming payments to the right customer or
invoice, and maintain an auditable off-chain record of what was received.

The product is built around Stellar Protocol 30 and CAP-84: **muxed contract
addresses** (`W...`), which combine a contract address (`C...`) with a 64-bit
multiplexing identifier. A payer sends an asset to the `W...` destination; the
Stellar Asset Contract (SAC) credits the underlying `C...` contract and emits
the identifier in the payment event. MuxLedger will verify those events and
attribute the payment off-chain.

> Official references checked 2026-12-16:
>
> - [CAP-84: Muxed Contract Addresses](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md)
> - [Stellar docs: pooled accounts, muxed accounts, and muxed contract addresses](https://developers.stellar.org/docs/build/guides/transactions/pooled-accounts-muxed-accounts-memos)
> - [Stellar docs: Stellar Asset Contract events and muxed addresses](https://developers.stellar.org/docs/tokens/stellar-asset-contract)

## The problem

Businesses that accept on-chain payments at scale need to give each customer
or invoice a distinct destination without deploying and funding a separate
account or contract for every one. Account muxing solved this for `G...`
accounts, but smart-contract-based custody lost the equivalent capability:
contract invocations cannot carry a transaction memo, so there was no reliable
per-payment identifier on the destination side. CAP-84 closes that gap by
letting a contract address carry a `uint64` multiplexing identifier.

A raw `W...` address is necessary but not sufficient. A business also needs to:

- issue destinations and map them to customers or invoices;
- know which contract and asset are in scope;
- detect incoming payments reliably and idempotently;
- distinguish an off-chain attribution ledger from the single on-chain balance;
- reconcile expected receivables against verified on-chain transfers.

MuxLedger is intended to provide that operational layer.

## Mental model

```text
On-chain (source of truth for asset movement)
  Stellar testnet
    └── Stellar Asset Contract for one supported asset
          └── one pooled contract account (C...)
                ├── W... with muxed id 101  ──┐
                ├── W... with muxed id 102  ──┼── all credit the same C... balance
                └── W... with muxed id 103  ──┘
                      │
                      │ verified payment events (identifier = to_muxed_id)
                      ▼
Off-chain (MuxLedger)
  destination → customer / invoice attribution
  idempotent event records → reconciliation state → future reporting
```

The `W...` address is an addressing and attribution mechanism, not an account.
It has no separate balance, sequence number, or storage entry on Stellar. The
underlying contract holds the asset.

## Product principles

1. **Stellar semantics are not reinvented.** Use official XDR, strkey, SDK, and
   RPC behavior. Validate addresses with the Stellar SDK rather than parsing
   prefixes by hand.
2. **Money and identifiers are exact.** Financial amounts never use
   floating-point arithmetic. Arbitrary 64-bit identifiers never become
   JavaScript `number` values; they remain canonical decimal strings.
3. **On-chain and off-chain state are distinct.** MuxLedger maintains an
   off-chain attribution and reconciliation ledger. It does not claim that each
   virtual destination holds funds on-chain.
4. **Verification before attribution.** Incoming events will be treated as
   untrusted input until verified against the configured network, contract, and
   asset, with reorg/finality and duplicate-delivery concerns handled
   explicitly.
5. **Boring, reproducible engineering.** Dependencies and toolchains are pinned,
   changes are tested, and infrastructure is introduced only when needed.

## Current status

The **AI-native engineering foundation is complete and verified**, including
workspace tooling, Fastify API, worker lifecycle, SQLite/Drizzle migrations,
CAP-84 address primitives, Soroban toolchain shell, CI, and Claude Code context.

The repository is now implementing the **initial product slice** defined in
[Scope](scope.md) and ADRs 0007–0009: single-tenant bearer-authenticated API,
CAP-84 destination issuance tied to customers/invoices, exact `i128` amounts,
verified and idempotent Soroban RPC ingestion, and derived invoice
reconciliation. It is still testnet-only, single-contract/single-asset, without
custody/signing, webhooks, multi-tenant auth, or mainnet. Implementation status
is tracked in the
[initial product slice plan](../plans/initial-product-slice-plan.md).
