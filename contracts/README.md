# MuxLedger contract workspace

This Rust/Soroban workspace exists to verify the Protocol 30 toolchain and to
build the minimal pooled destination contract used by the MuxLedger testnet
deployment. It is intentionally a **constructor-only shell**:

- no custom storage, events, authorization, or methods;
- no custody and no funds logic;
- CAP-84 muxed contract addresses (`W...`) and Stellar Asset Contract (SAC)
  `transfer` events provide the on-chain behavior MuxLedger reconciles.

## Toolchain

- Rust `1.99.1` with `wasm32v1-none` (pinned by `rust-toolchain.toml`)
- Stellar CLI `30.1.0`
- `soroban-sdk` `30.0.0` (pinned in `Cargo.toml` / `Cargo.lock`)

From the repository root:

```bash
pnpm contracts:fmt     # cargo fmt --all --check
pnpm contracts:clippy  # cargo clippy --workspace --all-targets --locked -- -D warnings
pnpm contracts:test    # cargo test --workspace --locked
pnpm contracts:build   # stellar contract build --locked
pnpm contracts:check   # all of the above
```

## Build output

`pnpm contracts:build` writes:

```text
target/wasm32v1-none/release/muxledger_contract.wasm
```

The optimized artifact is a small constructor-only WASM module with one
exported function (`__constructor`).

## Deploying a pooled contract

You need a funded Stellar testnet identity. Never commit keys; use the Stellar
CLI keyring or an environment-appropriate source account.

```bash
cd contracts
stellar contract deploy \
  --wasm target/wasm32v1-none/release/muxledger_contract.wasm \
  --source <funded-testnet-key-name> \
  --rpc-url https://soroban-testnet.stellar.org \
  --network-passphrase "Test SDF Network ; September 2015"
```

The deployed MuxLedger testnet pooled contract is:

```text
CANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY77BAW
```

It targets the native XLM SAC
(`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`) and receives
CAP-84 `W...` destinations. Destination addresses are derived off-chain by the
backend SDK boundary (`packages/stellar`), never stored as contract keys.

Deployment provenance on Stellar testnet (all `SUCCESS`):

- Create deployment account, ledger `6,278,757`:
  `4c7d35da9fd377182159ce6d60f87223988a59101d988c09c2312b9c19c7506b`
- Upload contract WASM, ledger `6,278,762`:
  `b22220633970cd55ed761d84d00d0c2bb605e1acd59f5a3e5cabd86007c8dd5e`
- Create contract, ledger `6,278,764`:
  `59ee2f114bbbc134d2eb5702efde1d126adca9f4bdaa92518b7b2314d1e699b6`
