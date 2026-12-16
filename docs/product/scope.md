# Scope

This document separates the **foundation** being built now from the initial
**product** scope that follows. Nothing in the product section is implemented
by the foundation.

## Initial product scope (planned, not implemented)

The first product iteration is intentionally narrow:

| Dimension         | Initial scope                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Network           | Stellar testnet only                                                                                                                  |
| Contract          | One deployed contract that receives the supported asset                                                                               |
| Asset             | One supported Stellar asset (SAC)                                                                                                     |
| Address type      | CAP-84 muxed contract addresses (`W...`)                                                                                              |
| Core capabilities | Issue virtual payment destinations; associate them with customers/invoices; attribute incoming payments; reconcile verified transfers |
| Chain integration | Stellar RPC / Soroban RPC for contract events and transaction verification                                                            |
| Persistence       | Off-chain SQLite ledger with idempotent event handling                                                                                |
| Operations        | Dashboard for visibility; API for application integration                                                                             |

The initial product must eventually answer these questions safely:

- Which contract and asset are in scope, and on which network?
- Which `W...` destination was issued, to whom, and for what purpose?
- Did a verified on-chain transfer actually credit the underlying contract with
  the supported asset and carry the expected multiplexing identifier?
- Has that transfer already been recorded, and is it safe to apply it exactly
  once to the off-chain reconciliation state?
- What is the difference between the pooled on-chain contract balance and the
  sum of off-chain attributed balances?

## Foundation scope (what this repository builds now)

The foundation exists to make the product work above predictable and safe. It
includes:

- A modular pnpm workspace with strict TypeScript and formatting/linting rules.
- Fastify API scaffolding with validated environment configuration, structured
  logging, centralized errors, and health/readiness endpoints.
- A separate worker entry point with a clean shutdown lifecycle, but no polling
  or ingestion.
- SQLite + Drizzle ORM setup, migration conventions, and database connectivity
  checks, with no product tables yet.
- A Next.js App Router dashboard shell that can display API reachability, with
  no product workflows.
- Pure domain primitives for safe 64-bit identifier handling, and a thin
  Stellar adapter that verifies CAP-84 address parsing through the official
  JavaScript SDK.
- An independent Soroban contract workspace with pinned Rust/SDK/CLI versions
  and a minimal contract shell that proves the build and test toolchain.
- Product, architecture, decision, and development documentation.
- Claude Code context: a lean `CLAUDE.md`, path-scoped rules, read-only
  reviewers, a project-specific migration skill, plugin settings, and the
  official Stellar documentation MCP configuration.
- CI validation, dependency-update policy, secret scanning, and safe Git
  defaults.

## Explicitly out of scope for the foundation

The foundation does **not** implement:

- payment initiation, signing, submission, or processing;
- virtual-account/destination issuance or lifecycle management;
- customer, invoice, or ledger business workflows;
- Soroban RPC polling, real-time indexing, or event ingestion;
- reconciliation algorithms or accounting reports;
- webhook delivery or outbound notifications;
- authentication, authorization, tenant isolation, or user management;
- custody, key generation, wallet integration, or secret storage;
- mainnet support, multi-contract/multi-asset support, or provider failover;
- production deployment infrastructure, paid services, or hosted databases.

See [Non-goals](non-goals.md) for durable exclusions beyond the foundation.
