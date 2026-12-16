# Local Setup

This guide takes a clean clone to a verified local environment, including the
implemented initial product slice. Commands run from the repository root unless
noted.

## 1. Install toolchains

| Tool        | Required version                                 | Source of truth                                             |
| ----------- | ------------------------------------------------ | ----------------------------------------------------------- |
| Node.js     | 26 LTS (`>=26.0.0 <27`; CI pins 26.15.0)         | `.nvmrc`, `package.json`                                    |
| pnpm        | 12.18.0                                          | `package.json#packageManager`                               |
| Rust        | 1.99.1 with `rustfmt`, `clippy`, `wasm32v1-none` | `contracts/rust-toolchain.toml`                             |
| Stellar CLI | 30.1.0 (required for contract WASM builds)       | [ADR 0005](../decisions/0005-soroban-contract-workspace.md) |

- Install Node 26.15.0 with your version manager (for example `fnm use` /
  `nvm install` reading `.nvmrc`). Any 26.x satisfies the engine range; 26.15.0
  is the CI-verified patch.
- Install pnpm 12.18.0 (Corepack if available, or the official pnpm installer).
  `packageManager` keeps it pinned.
- Entering `contracts/` makes rustup select Rust 1.99.1 from
  `rust-toolchain.toml`, install `rustfmt`/`clippy`, and add `wasm32v1-none`.
  Confirm:

```bash
cd contracts
rustup show active-toolchain
rustc --version
rustup target list --installed | grep wasm32v1-none
cd ..
```

- Install Stellar CLI 30.1.0 from the official
  [release](https://github.com/stellar/stellar-cli/releases/tag/v30.1.0). On
  macOS Apple Silicon:

```bash
curl -fsSL \
  https://github.com/stellar/stellar-cli/releases/download/v30.1.0/stellar-cli-30.1.0-aarch64-apple-darwin.tar.gz \
  -o /tmp/stellar-cli.tar.gz
tar -xzf /tmp/stellar-cli.tar.gz -C "$HOME/.local/bin" stellar
stellar version
```

On Linux x86_64 CI, use `stellar-cli-30.1.0-x86_64-unknown-linux-gnu.tar.gz` and
extract to a PATH directory. Stellar CLI 30.x is required by `soroban-sdk` 30.

## 2. Install JavaScript dependencies

```bash
pnpm install --frozen-lockfile
```

Lockfile/exact versions are authoritative. pnpm 12 enforces supply-chain policy
and only runs install scripts for explicitly allowed packages (`esbuild`,
`better-sqlite3`).

## 3. Configure local environment

```bash
cp .env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

`.`env.example`supplies a valid development placeholder token and valid
synthetic contract addresses so the app boots; production rejects those
placeholders.`apps/web/.env.example`supplies the matching local API token,
operator password, session secret, and display-only XLM metadata. Replace`API_ACCESS_TOKEN`, `DASHBOARD_PASSWORD`, `SESSION_SECRET`,
`STELLAR_CONTRACT_ID`, and `STELLAR_ASSET_CONTRACT_ID`with unique real values
for shared or production use. Keep`INGESTION_ENABLED=false` until the contract
values are real and you are ready to call RPC. Production deployment steps are
in [Deployment](deployment.md).

Validate configuration:

```bash
pnpm env:check
```

See [Environment Variables](environment.md) for every variable, precedence, and
secret rules.

## 4. Prepare the local database

```bash
pnpm db:migrate
```

This creates `apps/api/data/muxledger.db` (ignored) and applies committed
migrations: baseline, customers/invoices/destinations,
chain_payments/ingestion_cursors, and ingestion telemetry. Server and worker
never auto-migrate. Schema changes use
`.claude/skills/database-migration/SKILL.md`.

## 5. Run locally

```bash
pnpm dev:api      # Fastify API on http://127.0.0.1:3001
pnpm dev:web      # Operator console on http://localhost:3000
pnpm dev:worker   # Lifecycle/ingestion worker (no RPC polling while INGESTION_ENABLED=false)
```

Sign in at <http://localhost:3000/login> using the `DASHBOARD_PASSWORD` from
`apps/web/.env.local` (`local-operator-password-change-me` with the example
file). The console stores only an HttpOnly session cookie in the browser and
calls the API server-side using `API_ACCESS_TOKEN`.

Probes:

```bash
curl http://127.0.0.1:3001/health
curl http://127.0.0.1:3001/ready
```

### Product API smoke flow

Load the token from your env file (or export `API_ACCESS_TOKEN` manually), then
use authenticated `/v1` endpoints. Never commit the token or paste a real token
into shared logs.

```bash
set -a
source apps/api/.env
set +a
BASE=http://127.0.0.1:3001

# Unauthenticated calls return 401 unauthorized
curl -i -X POST "$BASE/v1/customers" \
  -H 'content-type: application/json' -d '{"name":"Acme"}'

CUSTOMER_ID=$(curl -fsS -X POST "$BASE/v1/customers" \
  -H "authorization: Bearer $API_ACCESS_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"name":"Acme","externalRef":"crm-001"}' | jq -r .id)

INVOICE_ID=$(curl -fsS -X POST "$BASE/v1/invoices" \
  -H "authorization: Bearer $API_ACCESS_TOKEN" \
  -H 'content-type: application/json' \
  -d "{\"customerId\":\"$CUSTOMER_ID\",\"reference\":\"INV-001\",\"amountMinor\":\"10000000\"}" \
  | jq -r .id)

DESTINATION_ID=$(curl -fsS -X POST "$BASE/v1/destinations" \
  -H "authorization: Bearer $API_ACCESS_TOKEN" \
  -H 'content-type: application/json' \
  -d "{\"invoiceId\":\"$INVOICE_ID\"}" | jq -r .id)

curl -fsS "$BASE/v1/invoices/$INVOICE_ID" \
  -H "authorization: Bearer $API_ACCESS_TOKEN" | jq
curl -fsS "$BASE/v1/payments" \
  -H "authorization: Bearer $API_ACCESS_TOKEN" | jq
```

Creation returns a `W...` address whose `to_muxed_id` is stored as a canonical
decimal string. Issuing it performs no on-chain action; payers send the
configured testnet asset to that destination with their own wallet/tools.

### Enabling verified RPC ingestion

1. Set real `STELLAR_CONTRACT_ID` (pooled `C...`) and
   `STELLAR_ASSET_CONTRACT_ID` (SAC `C...`) and optionally `STELLAR_RPC_URL`.
2. Run `pnpm db:migrate` and start `pnpm dev:worker` once to inspect logs with
   ingestion disabled if desired.
3. Set `INGESTION_ENABLED=true` (and optionally `INGESTION_START_LEDGER` within
   the RPC retained window; unset starts at current `latestLedger`).
4. Start/restart the worker. Look for `ingestion.poll_started` and
   `ingestion.poll_completed`, or `ingestion.poll_failed` with fail-closed
   behavior. See [Debugging](debugging.md).

Production-like builds:

```bash
pnpm build
pnpm start:api
pnpm start:web
pnpm start:worker
```

`pnpm build` emits bundled API entry points (including workspace packages/SDK)
under `apps/api/dist` and the Next.js build under `apps/web/.next`.

## 6. Set up Claude Code (AI-native environment)

Claude Code is the primary engineering agent; it is not required to build/test.
Open the repository, accept workspace trust (needed for project settings and
marketplaces), approve the official `stellar-docs` MCP when prompted, and
install the project-enabled plugins once:

```bash
claude plugin install superpowers@claude-plugins-official --scope project
claude plugin install security-guidance@claude-plugins-official --scope project
claude plugin install context7@claude-plugins-official --scope project
claude plugin install typescript-lsp@claude-plugins-official --scope project
claude plugin install rust-analyzer-lsp@claude-plugins-official --scope project
claude plugin install stellar-dev@stellar-dev --scope project
```

Restart or `/reload-plugins`; verify with `pnpm check:context` and `/mcp`.
`.mcp.json` contains only the read-only, keyless official Stellar Docs MCP
(`https://developers.stellar.org/mcp`). Never add credentials to committed
MCP/plugin config. See [ADR 0006](../decisions/0006-ai-native-context-architecture.md).

Optional local secret scan (gitleaks 8.30.1):

```bash
gitleaks dir . --config .gitleaks.toml --redact --verbose
```

## 7. Verify the workspace

```bash
pnpm verify           # format, lint, typecheck, 346 tests, builds, AI context
pnpm contracts:check  # Rust fmt/clippy/test + Stellar CLI WASM build
pnpm verify:all       # both (requires Stellar CLI on PATH)
```

Tests are hermetic: fake RPC clients and local SQLite, no live testnet calls in
CI. A manual read-only testnet RPC health probe can be run with the pinned SDK
client if desired; do not add network-dependent tests.

## Troubleshooting

| Symptom                                 | Likely fix                                                                                                      |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `Environment configuration is invalid`  | Check `apps/api/.env` against [Environment Variables](environment.md); raw values are never printed.            |
| `/v1/*` returns 401                     | Send `Authorization: Bearer <API_ACCESS_TOKEN>`; restart after changing env.                                    |
| `/ready` returns 503                    | Check DB path/permissions and close local locks; run `pnpm db:migrate`.                                         |
| `destination_allocation_failed`         | Injected/generated muxed ID collided 5 times; check RNG or existing records.                                    |
| Worker logs `worker.ingestion_disabled` | Expected when `INGESTION_ENABLED=false`; set true only with real contract/SAC config.                           |
| `ingestion.retention_gap` / poll failed | Cursor older than RPC retained history or RPC/verification failure. Do not skip; see [Debugging](debugging.md). |
| `stellar: command not found`            | Install Stellar CLI 30.1.0 on PATH.                                                                             |
| `can't find crate for core`             | `cd contracts && rustup target add wasm32v1-none`.                                                              |

More detail: [Testing](testing.md), [Debugging](debugging.md),
[Security policy](../../SECURITY.md).
