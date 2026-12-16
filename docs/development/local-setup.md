# Local Setup

This guide takes a clean clone to a verified local environment. Commands run
from the repository root unless noted.

## 1. Install toolchains

| Tool        | Required version                                 | Source of truth                                     |
| ----------- | ------------------------------------------------ | --------------------------------------------------- |
| Node.js     | 26 LTS (`>=26.0.0 <27`; CI pins 26.15.0)         | `.nvmrc`, `package.json`                            |
| pnpm        | 12.18.0                                          | `package.json#packageManager`                       |
| Rust        | 1.99.1 with `rustfmt`, `clippy`, `wasm32v1-none` | `contracts/rust-toolchain.toml`                     |
| Stellar CLI | 30.1.0 (required for contract WASM builds)       | `docs/decisions/0005-soroban-contract-workspace.md` |

- Install Node 26.15.0 with your version manager (for example
  `fnm use`/`nvm install` reading `.nvmrc`). Any 26.x release satisfies the
  engine range; 26.15.0 is the CI-verified patch.
- Install pnpm 12.18.0 (through Corepack if available, or the official pnpm
  installer). `packageManager` in `package.json` keeps the version pinned.
- Install Rust with `rustup`. Entering `contracts/` automatically selects Rust
  1.99.1 from `rust-toolchain.toml` and installs `rustfmt`, `clippy`, and
  `wasm32v1-none`. Confirm with:

```bash
cd contracts
rustup show active-toolchain
rustc --version
rustup target list --installed | grep wasm32v1-none
cd ..
```

- Install Stellar CLI 30.1.0 from the official
  [stellar-cli release](https://github.com/stellar/stellar-cli/releases/tag/v30.1.0).
  For example, on macOS Apple Silicon:

```bash
curl -fsSL \
  https://github.com/stellar/stellar-cli/releases/download/v30.1.0/stellar-cli-30.1.0-aarch64-apple-darwin.tar.gz \
  -o /tmp/stellar-cli.tar.gz
tar -xzf /tmp/stellar-cli.tar.gz -C "$HOME/.local/bin" stellar
stellar version
```

On Linux x86_64 CI, substitute
`stellar-cli-30.1.0-x86_64-unknown-linux-gnu.tar.gz` and extract to a PATH
directory such as `/usr/local/bin`. Stellar CLI 30.x is required by
`soroban-sdk` 30; the major versions must stay aligned.

## 2. Install JavaScript dependencies

```bash
pnpm install --frozen-lockfile
```

The lockfile and exact manifest versions are authoritative. pnpm 12 enforces
supply-chain policy and only runs install scripts for explicitly allowed
packages (`esbuild`, `better-sqlite3`).

## 3. Configure local environment

```bash
cp .env.example apps/api/.env
# Optional: only if overriding the default web API URL
cp apps/web/.env.example apps/web/.env.local
```

The API loads `apps/api/.env` when present; existing shell/CI variables take
precedence. The web app reads `API_BASE_URL` server-side and defaults to
`http://127.0.0.1:3001`. Validate the API environment before starting:

```bash
pnpm env:check
```

See [Environment Variables](environment.md) for every variable and security
rules.

## 4. Prepare the local database

```bash
pnpm db:migrate
```

This creates `apps/api/data/muxledger.db` (ignored by Git) and applies the
committed baseline migration. The server and worker never auto-migrate. The
baseline intentionally creates no product tables.

## 5. Run locally

Use separate terminals from the repository root:

```bash
pnpm dev:api      # Fastify API at http://127.0.0.1:3001
pnpm dev:web      # Next.js dashboard shell at http://127.0.0.1:3000
pnpm dev:worker   # Worker process; logs worker.started/worker.stopped only
```

Check the API directly:

```bash
curl http://127.0.0.1:3001/health
curl http://127.0.0.1:3001/ready
```

`/health` is liveness (`{"status":"ok","service":"muxledger-api"}`); `/ready`
runs `SELECT 1` against SQLite. The dashboard shows Reachable/Unavailable based
on `/health`.

To exercise production-like builds:

```bash
pnpm build
pnpm start:api
pnpm start:web
pnpm start:worker
```

`pnpm build` emits API entry points in `apps/api/dist` and the Next.js build in
`apps/web/.next`.

## 6. Set up Claude Code (AI-native environment)

Claude Code is the primary engineering agent, but it is not required to build
or test the repository. Open the repository in Claude Code, accept the
workspace trust dialog (required for project settings and marketplaces), and
approve the official `stellar-docs` MCP server when prompted. The project
`.claude/settings.json` enables the following plugins and registers the
`stellar-dev` marketplace; install each plugin once per clone/user:

```bash
claude plugin install superpowers@claude-plugins-official --scope project
claude plugin install security-guidance@claude-plugins-official --scope project
claude plugin install context7@claude-plugins-official --scope project
claude plugin install typescript-lsp@claude-plugins-official --scope project
claude plugin install rust-analyzer-lsp@claude-plugins-official --scope project
claude plugin install stellar-dev@stellar-dev --scope project
```

Start a fresh session (or `/reload-plugins`) after installing. Verify the
project instructions and MCP with `pnpm check:context` and `/mcp` in Claude
Code. `.mcp.json` contains only the read-only, keyless Stellar Developer Docs
server (`https://developers.stellar.org/mcp`). Never add credentials to
committed MCP/plugin configuration. See
[ADR 0006](../decisions/0006-ai-native-context-architecture.md) for the context
architecture and plugin rationale.

Optional local secret scan (gitleaks 8.30.1):

```bash
gitleaks dir . --config .gitleaks.toml --redact --verbose
```

## 7. Verify the workspace

JavaScript workspace (formatting, lint, typecheck, 121 tests, builds, AI context):

```bash
pnpm verify
```

Contract workspace (requires Stellar CLI on PATH for the WASM build):

```bash
pnpm contracts:check
```

Or run both when Stellar CLI is installed:

```bash
pnpm verify:all
```

## Quick troubleshooting

| Symptom                                       | Likely fix                                                                       |
| --------------------------------------------- | -------------------------------------------------------------------------------- |
| `ERR_PNPM_OUTDATED_LOCKFILE`                  | Run `pnpm install` with the pinned pnpm version, or reset local lockfile edits   |
| `Environment configuration is invalid`        | Check `apps/api/.env` against `.env.example`; errors never echo raw values       |
| `/ready` returns 503                          | Run `pnpm db:migrate`; inspect API logs for the server-side error                |
| Dashboard says Unavailable                    | Start the API, confirm `curl http://127.0.0.1:3001/health`, check `API_BASE_URL` |
| `stellar: command not found`                  | Install Stellar CLI 30.1.0 and ensure it is on PATH                              |
| `can't find crate for core` on contract build | Run `cd contracts && rustup target add wasm32v1-none`                            |

More detail: [Testing](testing.md), [Debugging](debugging.md),
[Security policy](../../SECURITY.md).
