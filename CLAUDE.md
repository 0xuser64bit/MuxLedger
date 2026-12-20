# CLAUDE.md — MuxLedger Engineering Guide

MuxLedger is Stellar-native virtual-account reconciliation infrastructure. A
business will issue virtual payment destinations using Stellar CAP-84 muxed
contract addresses (`W...`), associate them with customers/invoices, and
reconcile incoming payments from verified Soroban RPC events.

**Current phase: production testnet product deployed and verified.** ADRs
0007–0010 define the accepted scope: single-tenant bearer API, testnet-only
one-contract/one-SAC ingestion, immutable CAP-84 destinations and exact `i128`
reconciliation, plus a deployable authenticated operator console with
server-side sessions and ingestion telemetry. Multi-user accounts/RBAC,
mainnet, custody/signing, webhooks, and custom contract logic remain out of
scope unless explicitly requested with an ADR.

## Critical invariants (never violate)

1. **No floating-point money.** Financial amounts use exact integer/decimal
   representations only. Never use JS `number` arithmetic for amounts.
2. **No numeric uint64 identifiers.** Arbitrary 64-bit identifiers stay
   canonical decimal strings (`Uint64String`), never JavaScript `number`.
3. **Verify chain data.** Incoming transactions/events are untrusted until
   verified against the configured network, contract, asset, and protocol rules.
4. **At-least-once ingestion.** Event processing is idempotent: DB-unique event
   IDs, verified transaction/ledger checks, and atomic payment+cursor semantics.
   Cursor/retention gaps fail closed; never silently skip ledgers.
5. **No secrets in the repo.** Never commit, log, or expose private keys,
   credentials, tokens, or `.env` values. Use redaction and `.env.example`.
6. **Off-chain ≠ on-chain balance.** An attributed off-chain ledger balance is
   not the pooled on-chain asset balance, and a `W...` address has no separate
   on-chain balance.
7. **CAP-84 semantics.** A `W...` address is a contract ID (`C...`) + `uint64`
   identifier used as a destination (e.g. SAC `transfer` `to`). The SAC emits
   the base `C...` as `to` and the ID as `to_muxed_id`. Muxed addresses are not
   valid contract storage keys.
8. **Single-tenant token boundary.** `API_ACCESS_TOKEN` protects all `/v1`
   routes in constant time; health probes stay public. It authorizes only the
   off-chain API, never on-chain actions. No custody, signing, or transaction
   submission exists.
9. **Browser session boundary.** The API token, operator password, and session
   signing secret stay server-side. Browsers hold only the HMAC-signed
   `HttpOnly` session cookie; console pages/actions call the API server-side.

## Architecture map

```text
apps/api        Fastify /v1 (bearer auth, issuance, reconciliation, payments
                filters, paginated operator read views, status telemetry)
                + worker ingestion + SQLite/Drizzle
                + explicit migrations and online backup CLI
apps/web        Authenticated Next.js operator console (server-side BFF,
                HMAC sessions, exact display formatting, no DB/SDK access)
packages/domain Exact uint64/i128 + invoice-balance primitives, zero runtime deps
packages/stellar/ Only backend home for @stellar/stellar-sdk: addresses,
                CAP-84 SAC event decoder, RPC client, test-only /testing subpath
contracts/      Standalone Rust/Soroban workspace (constructor-only shell)
docs/           Product, architecture, ADRs, development, plans
.claude/        Path rules, read-only reviewers, project skill, settings
```

Dependency direction: `apps/api → packages/stellar → packages/domain` and
`apps/api → packages/domain`. `packages/domain` imports no frameworks, SDKs, or
I/O. The worker never imports Fastify routes. `apps/web` talks to the API only
over HTTP from server-side code; it never imports SQLite/Drizzle or Stellar
SDKs and never exposes tokens to browser bundles.

## Read only what the task needs

| When the task involves…                                  | Read first                                                                                           |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Product intent, scope, terms, exclusions                 | `docs/product/overview.md`, `scope.md`, `glossary.md`, `non-goals.md`                                |
| System boundaries or component ownership                 | `docs/architecture/overview.md`, `components.md`                                                     |
| Planning a new flow or changing an existing one          | `docs/architecture/data-flows.md`                                                                    |
| Questioning or changing a technology/architecture choice | `docs/decisions/README.md` and the relevant ADR                                                      |
| Stellar addresses, CAP-84, SDK, RPC, or contracts        | `docs/decisions/0004-stellar-integration-and-cap84.md`, `0005-soroban-contract-workspace.md`         |
| Product slice status or resuming product work            | `docs/plans/initial-product-slice-plan.md`, `docs/product/scope.md`                                  |
| Auth, network/config scope, issuance, ingestion          | ADRs `0007`, `0008`, `0009` in `docs/decisions/`                                                     |
| Operator console, sessions, telemetry, deployment        | ADR `0010`, `docs/plans/production-release-plan.md`, `docs/development/deployment.md`                |
| Setup, env vars, tests, debugging                        | `docs/development/` (see `local-setup.md`, `environment.md`, `testing.md`, `debugging.md`)           |
| Foundation history                                       | `docs/plans/foundation-implementation-plan.md`                                                       |
| Database schema or migration work                        | `.claude/skills/database-migration/SKILL.md` and `docs/decisions/0003-sqlite-drizzle-persistence.md` |

## Commands

Run commands from the repository root. Exact versions live in `package.json`,
`pnpm-lock.yaml`, `contracts/Cargo.lock`, and `contracts/rust-toolchain.toml`.

| Goal                            | Command                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------- |
| Install JS workspace            | `pnpm install --frozen-lockfile`                                                |
| Local API/web env setup         | `cp .env.example apps/api/.env`, `cp apps/web/.env.example apps/web/.env.local` |
| Generate / apply DB migrations  | `pnpm db:generate` / `pnpm db:migrate`                                          |
| Online SQLite backup            | `pnpm db:backup ./data/backup.db`                                               |
| Run API / web / worker locally  | `pnpm dev:api` / `pnpm dev:web` / `pnpm dev:worker`                             |
| Format / verify formatting      | `pnpm format` / `pnpm format:check`                                             |
| Lint / typecheck / JS tests     | `pnpm lint` / `pnpm typecheck` / `pnpm test`                                    |
| Build apps                      | `pnpm build`                                                                    |
| Validate AI context files       | `pnpm check:context`                                                            |
| Full JS verification            | `pnpm verify`                                                                   |
| Contracts fmt/clippy/test/build | `pnpm contracts:fmt`, `contracts:clippy`, `contracts:test`, `contracts:build`   |
| Full contracts verification     | `pnpm contracts:check` (needs Stellar CLI 30.x)                                 |
| Full repository verification    | `pnpm verify:all`                                                               |

Details for setup, environment, tests, debugging, and production deployment are
in `docs/development/local-setup.md`, `environment.md`, `testing.md`,
`debugging.md`, and `deployment.md`. Run `pnpm contracts:*` from the root or
`cargo`/`stellar` inside `contracts/` so `rust-toolchain.toml` is selected.

## Working rules

- **Explore before editing.** Check `git status`, read relevant docs/rules, and
  look for existing patterns. Preserve user work; never overwrite blindly.
- **Use installed workflows; don't duplicate them.** Use Superpowers skills for
  brainstorming/planning, TDD, systematic debugging, verification, and code
  review. Use the official Stellar Dev skill plus the `stellar-docs` MCP for
  Stellar questions. Use Security Guidance for security-sensitive changes.
  Project-specific skills live only in `.claude/skills/`.
- **Verify protocol claims against official sources.** The Stellar Dev skill
  may lag current protocol releases. Prefer the Stellar Docs MCP
  (`https://developers.stellar.org/mcp`), CAP/SEP specs in
  `stellar/stellar-protocol`, official SDK releases, and current npm/crates
  metadata. Never invent compatibility, test results, or protocol behavior.
- **TDD for behavior changes.** Write a failing test first, implement the
  smallest correct change, confirm green, then refactor. Bug fixes include a
  regression test. Run formatting, linting, typechecking, and relevant tests
  before claiming success.
- **Keep it boring and minimal.** Do not add dependencies, infrastructure,
  abstractions, or packages without a concrete reason. Record material
  architecture decisions as an ADR under `docs/decisions/`.
- **Respect non-goals.** Implement only the accepted product slice; no
  placeholder routes/tables/contract methods. No custody, signing, key handling,
  multi-tenant auth, mainnet, webhooks, or paid services unless explicitly
  scoped with an ADR. Issuance creates off-chain records only; only the worker
  polls RPC when ingestion is explicitly enabled.
- **Database changes are explicit.** Never auto-migrate on server/worker start;
  never edit an applied migration. Follow the `database-migration` skill.
- **Commit discipline.** Small coherent conventional commits; inspect the full
  diff; never commit broken, unverified, or secret-bearing changes. Do not add
  co-author trailers unless the user explicitly requests them.
- **Keep context truthful and lean.** Update affected docs, ADRs, and the
  foundation plan in the same change. If code and docs conflict, stop and
  surface it. Keep `CLAUDE.md` under the validator's 200-line budget; put
  detail in docs or path-scoped rules.
- **Path rules load automatically.** `.claude/rules/*.md` add specific
  constraints for financial, API/worker, database, Stellar/contract, and
  frontend files. Read the matching rule before editing those paths.
