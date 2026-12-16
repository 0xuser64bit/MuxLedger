# MuxLedger Foundation Implementation Plan

Status: **In progress — milestones 1–9 verified; final docs and clean-clone validation in progress**
Started: 2026-12-16
Owner: Founding engineering / Claude Code

This is the persistent resumable plan for establishing the MuxLedger engineering
foundation. It is updated in the same commit as each completed milestone. The
foundation deliberately excludes payment processing, virtual-account issuance,
reconciliation, authentication, custody, live indexing, and webhook delivery.

## Target architecture

- Modular monolith managed as a pnpm workspace.
- `apps/api`: Fastify HTTP service, separate worker entry point, SQLite via
  Drizzle ORM, environment validation, structured logging, centralized errors.
- `apps/web`: Next.js App Router dashboard shell that reports API reachability
  without implementing product workflows.
- `packages/domain`: pure TypeScript safety primitives.
- `packages/stellar`: Stellar SDK boundary, CAP-84 aware address handling.
- `contracts`: independent Rust workspace using Soroban SDK 30 and
  `wasm32v1-none`; contains only a toolchain-verifying contract shell.
- `docs`: product, architecture, ADRs, development guides, and this plan.
- `.claude`: lean instructions, path-scoped rules, read-only reviewers, one
  project-specific migration skill, plugin settings, and Stellar Docs MCP.

## Locked technology choices

| Area            | Choice                                                | Evidence                                                                                      |
| --------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Runtime         | Node.js 26 LTS                                        | Local 26.12.1; CI pins 26.15.0                                                                |
| Package manager | pnpm 12.18.0                                          | Local version; pinned via `packageManager`                                                    |
| TypeScript      | 6.0.3                                                 | `typescript-eslint` 8.76.0 supports `<6.1.0`; TS 7.0.2 is not yet in peer range               |
| Web             | Next.js 16.5.2, React 19.3.1                          | Current npm stable releases                                                                   |
| API             | Fastify 5.12.10                                       | Current npm stable release                                                                    |
| Database        | SQLite + Drizzle 0.45.4 + `better-sqlite3` 13.2.0     | Stable Drizzle release; `node:sqlite` driver is RC-only; `better-sqlite3` verified on Node 26 |
| Stellar JS      | `@stellar/stellar-sdk` 17.5.0                         | Official docs: JS SDK 17.3.0+ parses CAP-84 `W...` addresses                                  |
| Contracts       | Rust 1.99.1, `soroban-sdk` 30.0.0, Stellar CLI 30.1.0 | Protocol 30 / CAP-84; SDK 30 requires CLI 30+ and `wasm32v1-none`                             |

## Commit plan

| #   | Commit                                                                          | Scope                                                                           | Status   |
| --- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | -------- |
| 1   | `chore: bootstrap pnpm workspace, tooling, and foundation plan`                 | Git, workspace, strict TS, ESLint, Prettier, lockfile, plan                     | Complete |
| 2   | `docs: define product context, architecture, and ADRs`                          | Product docs, architecture, ADR foundation, root README                         | Complete |
| 3   | `feat(claude): add AI-native context, rules, agents, and docs MCP`              | Lean `CLAUDE.md`, path rules, reviewers, settings, context validator            | Complete |
| 4   | `feat(domain): add safe uint64 and CAP-84 address primitives`                   | `packages/domain`, `packages/stellar`, Vitest, CAP-84 tests                     | Complete |
| 5   | `ci: add validation workflow, dependency updates, and secret scanning`          | GitHub Actions checks, Dependabot, gitleaks                                     | Complete |
| 6   | `feat(api): add Fastify API foundation with config, logging, and health checks` | API server, validated env, logger, errors, `/health`                            | Complete |
| 7   | `feat(api): add SQLite persistence, migration workflow, and worker scaffold`    | Drizzle, migrations, `/ready`, worker entry, migration skill                    | Complete |
| 8   | `feat(web): add Next.js dashboard shell and API health probe`                   | Dashboard shell, server-only env, API health status                             | Complete |
| 9   | `feat(contracts): scaffold Soroban workspace and verify WASM build`             | Rust toolchain, contract shell, tests, CLI build, CI job                        | Complete |
| 10  | `docs: add environment examples and developer guides`                           | `.env.example`, development/security docs, updated README, CLAUDE.md, validator | Complete |
| 11  | `docs: record clean-clone validation and finalize handoff`                      | Clean-clone verification, final plan status, session handoff notes              | Planned  |

## Security-critical invariants

1. Never use floating-point arithmetic for financial amounts.
2. Never convert arbitrary uint64 identifiers to JavaScript numbers; keep them
   as canonical decimal strings (and `bigint` only where an API requires it).
3. Never trust incoming transaction or event data without verification.
4. Design event processing for at-least-once delivery and idempotent writes.
5. Never expose private keys, secrets, or credentials in code, logs, or Git.
6. Never confuse an off-chain ledger balance with an on-chain asset balance.
7. A `W...` address identifies an off-chain attribution; it does not create a
   separate on-chain balance and is not a valid contract storage key.

## Verification log

| Commit | Checks run                                                                                                    | Result                                                                                                                  |
| ------ | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 1      | `pnpm install`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck`                                            | Passed; no workspace packages exist yet, so typecheck had no projects                                                   |
| 2      | `pnpm format:check`, `pnpm lint` on documentation and root files                                              | Passed                                                                                                                  |
| 3      | `pnpm verify` (format, lint, typecheck, test, build, check:context)                                           | Passed; 146 context checks, CLAUDE.md 118 lines; MCP initialize verified with curl                                      |
| 4      | `pnpm verify`; red test run observed before implementation                                                    | Passed; 55 tests (domain 34, stellar 21); typecheck and lint clean                                                      |
| 5      | `pnpm verify`; gitleaks 8.30.1 `dir`/`detect`; YAML parse                                                     | Passed; no leaks found; workflow not yet run on GitHub (local repo only)                                                |
| 6      | `pnpm verify`; runtime smoke test of built server + curl `/health` + SIGTERM; `env:check` valid/invalid       | Passed; 88 JS tests (API 33, domain 34, stellar 21); invalid env values not echoed                                      |
| 7      | `pnpm verify`; `db:generate`, `drizzle-kit check`; bundled migrate CLI, server `/ready`, worker SIGTERM smoke | Passed; 106 JS tests (API 51, domain 34, stellar 21); migration replay idempotent; worker stays alive and logs shutdown |
| 8      | `pnpm verify`; `next build`; production `next start` smoke with API up (Reachable) and down (Unavailable)     | Passed; 121 JS tests (web 15); dynamic page does not require API at build time                                          |
| 9      | `pnpm contracts:fmt`, `contracts:clippy`, `contracts:test`, `contracts:build` with Stellar CLI 30.1.0         | Passed; 1 Rust test; WASM built via `stellar contract build` (499 bytes, constructor only)                              |
| 10     | `pnpm verify`; context validator on docs/examples; `gitleaks dir`                                             | Passed; 191 context checks, CLAUDE.md 124 lines, 29 Markdown files; no leaks found                                      |

## Session handoff notes

- Read `CLAUDE.md` first, then `docs/architecture/overview.md`.
- Do not implement MuxLedger product features while executing this plan.
- Keep `docs/plans/foundation-implementation-plan.md` current in every
  foundation commit so a fresh session can resume from the next planned row.
