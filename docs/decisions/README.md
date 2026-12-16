# Architecture Decision Records

Architecture Decision Records (ADRs) capture decisions that are expensive to
reverse or that future engineers and AI agents are likely to question. They
record context, the decision, consequences, and alternatives considered.

## Process

- Copy the structure of an existing ADR to `NNNN-short-title.md`.
- Use a sequential four-digit number and a status of `Proposed`, `Accepted`,
  `Superseded by ADR-NNNN`, or `Deprecated`.
- Record decisions when they are made. Do not silently edit an accepted decision
  to mean something new; supersede it with a new ADR and update the index.
- Keep ADRs concise and specific to MuxLedger. Link official sources for
  protocol or library behavior.

## Index

| ADR                                              | Title                                                | Status   |
| ------------------------------------------------ | ---------------------------------------------------- | -------- |
| [0001](0001-modular-monolith-and-workspace.md)   | Modular monolith and pnpm workspace boundaries       | Accepted |
| [0002](0002-typescript-runtime-and-toolchain.md) | TypeScript runtime, toolchain, and build strategy    | Accepted |
| [0003](0003-sqlite-drizzle-persistence.md)       | SQLite, Drizzle ORM, and explicit migrations         | Accepted |
| [0004](0004-stellar-integration-and-cap84.md)    | Stellar integration boundary and CAP-84 strategy     | Accepted |
| [0005](0005-soroban-contract-workspace.md)       | Soroban contract workspace and protocol-30 toolchain | Accepted |
| [0006](0006-ai-native-context-architecture.md)   | AI-native context architecture for Claude Code       | Accepted |
