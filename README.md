# MuxLedger

MuxLedger is Stellar-native virtual-account reconciliation infrastructure. It is
being designed to let businesses issue virtual payment destinations using
Stellar CAP-84 muxed contract addresses (`W...`), associate those destinations
with customers or invoices, and reconcile incoming payments from Soroban RPC
events.

> **Foundation status:** this repository currently contains the engineering
> foundation only. Payment processing, virtual-account issuance, reconciliation,
> authentication, custody, live indexing, and webhook delivery are intentionally
> not implemented. See [Non-goals](docs/product/non-goals.md).

## Repository map

| Path               | Responsibility                                                      |
| ------------------ | ------------------------------------------------------------------- |
| `apps/api`         | Fastify API, worker entry point, SQLite/Drizzle persistence         |
| `apps/web`         | Next.js dashboard shell                                             |
| `packages/domain`  | Pure TypeScript financial/identifier primitives                     |
| `packages/stellar` | Stellar SDK adapter boundary                                        |
| `contracts`        | Independent Rust/Soroban contract workspace                         |
| `docs`             | Product, architecture, ADRs, development guides, and plans          |
| `.claude`          | Claude Code rules, read-only reviewers, project skill, and settings |

## Architecture and decisions

- [Architecture overview](docs/architecture/overview.md)
- [Component responsibilities](docs/architecture/components.md)
- [Data flows](docs/architecture/data-flows.md)
- [Architecture Decision Records](docs/decisions/README.md)
- [Foundation implementation plan](docs/plans/foundation-implementation-plan.md)

## Prerequisites

- Node.js 26 LTS (`.nvmrc` pins the CI patch version)
- pnpm 12.18.0 (pinned through `packageManager`)
- Rust 1.99.1 with `rustfmt`, `clippy`, and `wasm32v1-none` for the contract
  workspace
- Stellar CLI 30.1.0 for `stellar contract build`

Detailed setup, environment, testing, and debugging instructions are added as
the corresponding workspaces land in the foundation plan.

## Documentation

- [Product overview](docs/product/overview.md)
- [Initial scope](docs/product/scope.md)
- [Domain glossary](docs/product/glossary.md)
- [Non-goals](docs/product/non-goals.md)

## License

Proprietary and unlicensed at this stage. All rights reserved.
