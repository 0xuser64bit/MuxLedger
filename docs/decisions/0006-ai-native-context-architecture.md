# ADR 0006: AI-Native Context Architecture for Claude Code

- Status: Accepted
- Date: 2026-12-16

## Context

Claude Code is the primary engineering agent for MuxLedger. Each new session
starts without memory of previous conversations unless project context is
checked in and loaded deliberately. Dumping all product, architecture, security,
and development material into one instruction file consumes context on every
turn and reduces adherence. Upstream plugins already provide disciplined
planning, TDD, debugging, code review, security guidance, and Stellar protocol
knowledge; copying those workflows into the repository would create drift and
maintenance burden.

The project also has high-consequence domain constraints (financial exactness,
uint64 safety, untrusted chain input) that must be visible during the relevant
edits without requiring the user to restate them.

## Decision

Use **progressive disclosure** layered on Claude Code's native features:

1. **`CLAUDE.md`** (root, kept lean, target under ~150 lines): product identity,
   critical invariants, architecture map, verified commands, workflow rules, and
   a precise "read when" routing table to deeper documents. It is an index and
   contract, not an encyclopedia.
2. **`docs/`** holds durable context:
   - `docs/product/` — overview, scope, glossary, non-goals.
   - `docs/architecture/` — system overview, component responsibilities, data
     flows (clearly labeling planned flows).
   - `docs/decisions/` — ADRs with alternatives and consequences.
   - `docs/development/` — local setup, environment, testing, debugging.
   - `docs/plans/` — persistent resumable implementation plans.
3. **`.claude/rules/*.md`** are path-scoped with YAML `paths` frontmatter so
   financial, backend, database, Stellar/contract, and frontend constraints load
   only for matching files. They encode actionable, narrow rules and point to
   docs for rationale.
4. **`.claude/agents/*.md`** are a small set of **read-only** specialist
   reviewers (no Edit/Write tools):
   - `stellar-protocol-reviewer` checks Stellar/CAP-84/SDK semantics and
     protocol verification discipline.
   - `security-invariants-reviewer` checks financial exactness, identifier
     safety, secrets, error leakage, and untrusted-input/idempotency assumptions.
5. **`.claude/skills/`** contains only genuinely project-specific reusable
   workflows not covered by installed plugins. The foundation adds one:
   `database-migration` for the Drizzle schema → generated SQL → review →
   explicit migration → test → documentation workflow. General TDD, planning,
   debugging, review, and Stellar development are delegated to plugins.
6. **Plugins** (from official marketplaces, installed per user/project by Claude
   Code, not vendored here):
   - `superpowers@claude-plugins-official` — planning, TDD, debugging,
     verification, code review workflows.
   - `security-guidance@claude-plugins-official` — security warnings/reviews on
     edits and commits.
   - `context7@claude-plugins-official` — version-specific library docs via
     hosted MCP.
   - `typescript-lsp@claude-plugins-official` and
     `rust-analyzer-lsp@claude-plugins-official` — code intelligence.
   - `stellar-dev@stellar-dev` — official Stellar Development Foundation
     skills for Soroban, JS SDK, RPC, assets, and security. Marketplace
     `stellar-dev` is registered via `extraKnownMarketplaces` pointing at
     `github.com/stellar/stellar-dev-skill`.
     `.claude/settings.json` enables these keys, but installing plugins remains an
     explicit user step (Claude Code does not auto-install project-enabled
     plugins). The skill's version references are not trusted blindly: this repo
     re-verifies protocol/SDK versions against official docs and releases.
7. **Project MCP (`.mcp.json`)**: remote HTTP server `stellar-docs` at
   `https://developers.stellar.org/mcp` (official Stellar Developer Docs,
   read-only). It requires no secret. Users approve project MCP servers on first
   use. Context7 comes through its plugin; no duplicate project entry.
8. **Repository context validator**: `pnpm check:context` (Node built-in only)
   verifies required context files, local Markdown links, rule/agent/skill
   frontmatter, read-only agent tools, plugin/MCP JSON shape, and that
   `CLAUDE.md` stays within a size budget. CI runs it so instructions cannot
   silently rot.

## Consequences

- `CLAUDE.md` remains cheap to load every session; details load only when
  relevant. The validator catches broken references and malformed frontmatter.
- Plugin installation is per-user; a fresh clone will show project-enabled
  plugins as not installed until the documented `claude plugin install` commands
  are run. The repository still works without plugins for basic navigation.
- Project rules and agents are reviewed like code. The context validator checks
  structure, not semantic truth; reviewers must update docs when verified
  behavior changes.
- Third-party skills may lag protocol releases (for example, the Stellar skill
  was authored against protocol 29). The Stellar Docs MCP and official release
  notes are authoritative when they conflict.
- No custom skills for planning, TDD, brainstorming, generic security review, or
  generic Stellar development are created, avoiding duplication and drift.

## Alternatives considered

- **One large `CLAUDE.md` with all documentation imported:** rejected; high
  per-session token cost and lower rule adherence.
- **Vendoring Superpowers/Stellar skills into `.claude/skills/`:** rejected;
  upstream updates, attribution, and duplication make this fragile. Use official
  plugin marketplaces.
- **Many project agents/skills for every conceivable task:** rejected; sparse,
  high-value specialized reviewers are easier to maintain and less likely to
  conflict with installed plugins.
- **Auto-approving all project MCP servers in settings:** rejected; project MCP
  configuration should remain a visible, trusted choice. The official docs
  server is read-only and keyless, so approval friction is minimal.
- **Relying on memory or chat history:** rejected; decisions and handoff state
  must be checked into Git and verified in CI.
