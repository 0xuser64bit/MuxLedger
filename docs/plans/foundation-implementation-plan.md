# MuxLedger Foundation Implementation Plan

Status: **Complete — all foundation milestones verified (2026-12-16)**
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
| 11  | `docs: record clean-clone validation and finalize handoff`                      | Clean-clone verification, final plan status, session handoff notes              | Complete |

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

| Commit | Checks run                                                                                                                                                             | Result                                                                                                                                                                                                                                                                                  |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1      | `pnpm install`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck`                                                                                                     | Passed; no workspace packages exist yet, so typecheck had no projects                                                                                                                                                                                                                   |
| 2      | `pnpm format:check`, `pnpm lint` on documentation and root files                                                                                                       | Passed                                                                                                                                                                                                                                                                                  |
| 3      | `pnpm verify` (format, lint, typecheck, test, build, check:context)                                                                                                    | Passed; 146 context checks, CLAUDE.md 118 lines; MCP initialize verified with curl                                                                                                                                                                                                      |
| 4      | `pnpm verify`; red test run observed before implementation                                                                                                             | Passed; 55 tests (domain 34, stellar 21); typecheck and lint clean                                                                                                                                                                                                                      |
| 5      | `pnpm verify`; gitleaks 8.30.1 `dir`/`detect`; YAML parse                                                                                                              | Passed; no leaks found; workflow not yet run on GitHub (local repo only)                                                                                                                                                                                                                |
| 6      | `pnpm verify`; runtime smoke test of built server + curl `/health` + SIGTERM; `env:check` valid/invalid                                                                | Passed; 88 JS tests (API 33, domain 34, stellar 21); invalid env values not echoed                                                                                                                                                                                                      |
| 7      | `pnpm verify`; `db:generate`, `drizzle-kit check`; bundled migrate CLI, server `/ready`, worker SIGTERM smoke                                                          | Passed; 106 JS tests (API 51, domain 34, stellar 21); migration replay idempotent; worker stays alive and logs shutdown                                                                                                                                                                 |
| 8      | `pnpm verify`; `next build`; production `next start` smoke with API up (Reachable) and down (Unavailable)                                                              | Passed; 121 JS tests (web 15); dynamic page does not require API at build time                                                                                                                                                                                                          |
| 9      | `pnpm contracts:fmt`, `contracts:clippy`, `contracts:test`, `contracts:build` with Stellar CLI 30.1.0                                                                  | Passed; 1 Rust test; WASM built via `stellar contract build` (499 bytes, constructor only)                                                                                                                                                                                              |
| 10     | `pnpm verify`; context validator on docs/examples; `gitleaks dir`                                                                                                      | Passed; 191 context checks, CLAUDE.md 124 lines, 29 Markdown files; no leaks found                                                                                                                                                                                                      |
| 11     | Clean clone of `72c5daa`: `pnpm install --frozen-lockfile`, copy `.env.example`, `env:check`, `db:migrate`, `pnpm verify`, `pnpm contracts:check` (Stellar CLI 30.1.0) | Passed; 121 JS tests + 1 Rust test; WASM 499 bytes; 0 tracked modifications. GitHub-hosted CI and interactive Claude CLI plugins were not run locally (no remote/push; CLI absent); workflow YAML/commands, context validator, and Stellar Docs MCP `initialize` were verified locally. |

## Session handoff notes (foundation complete)

- Read `CLAUDE.md` first, then `docs/architecture/overview.md` and the ADRs
  relevant to the task. This plan is complete; product work has **not** started.
- Do not treat this plan as permission to implement product features. Get
  explicit product scope before writing payment, issuance, reconciliation,
  authentication, custody, ingestion, or webhook code.
- Recommended first product design steps (each needs an ADR/design and review):
  1. Decide on-chain contract responsibilities: whether MuxLedger needs custom
     Soroban logic beyond receiving at an existing pooled contract/SAC, plus the
     custody/authorization/signing boundary. The current contract shell exposes
     only a constructor.
  2. Design destination issuance: identifier allocation/collision rules,
     association with customers/invoices, lifecycle/audit constraints.
  3. Design RPC ingestion: event cursor/backfill handling, finality/reorg
     policy, transaction/event verification, stable idempotency identity, and
     atomic deduplication + ledger writes. Verify current RPC retention and
     event formats against the Stellar Docs MCP before coding.
  4. Design auth/tenant isolation and operator workflows, then webhook
     subscription/delivery if still in scope.
- Use `.claude/skills/database-migration/SKILL.md` for the first product schema
  and migration. Never auto-migrate at boot.
- Verify protocol/SDK claims against official docs and releases. Keep the
  Stellar Dev plugin/skill as orientation, not unquestioned authority.
- Known validation boundaries: CI workflow YAML and its commands were verified
  locally, but GitHub-hosted CI has not executed because this local repository
  has no remote/push. Claude Code plugins must be installed per user (see
  `docs/development/local-setup.md`); the interactive CLI was unavailable in
  this environment, so `.claude` configuration was validated structurally plus
  via the live Stellar Docs MCP initialize handshake.
- Verification entry points: `pnpm verify`, `pnpm contracts:check` (Stellar CLI
  30.x on PATH), `pnpm verify:all`. Update docs/ADRs in the same commit as
  behavior changes; do not add co-author trailers unless requested.
