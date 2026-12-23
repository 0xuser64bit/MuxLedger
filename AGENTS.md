# Working on MuxLedger

MuxLedger gives every invoice its own Stellar address (CAP-84 `W...`), matches
payments to invoices, and compares its ledger with the chain. Testnet only.

## Run it

```bash
pnpm install --frozen-lockfile
pnpm demo         # deploys a treasury to testnet and starts everything on :3000
pnpm demo:check   # proves the whole flow on testnet, then exits 0 or 1
```

Needs Node.js 26, pnpm 12.18, internet access and free ports 3000 and 3001
(`demo:check` uses 3101 and 3102). No environment variables, wallet or Rust.
State is kept in `.demo/`. Move that folder away to start over.

## Check a change

```bash
pnpm verify           # format, lint, types, unit tests, builds
pnpm test:e2e         # stop pnpm demo first, it uses the same ports
pnpm contracts:check  # only for changes in contracts/
```

## Rules that are easy to break

- Money is a string of base units or a `bigint`. Never a `number`.
- So is the `u64` in an address. It does not fit in a `number`.
- Only `packages/stellar` imports `@stellar/stellar-sdk`. Browser code uses
  `@muxledger/stellar/client`.
- The server holds no Stellar keys. Payments, settlements and refunds are signed
  in the browser.
- The worker may stop, but never skip. Advance the cursor only after every event
  in the range is recorded.
- A payment, its effect on an invoice and its webhook are written in one
  transaction.
- After changing the contract, run `pnpm contracts:build`, copy the WASM to
  `contracts/artifacts/` and run `pnpm demo:check`.
- In the web app, yellow (`--money`) means money confirmed on Stellar. Use it
  for nothing else.

Environment variables are explained in `.env.example` and `apps/web/.env.example`.
Design decisions are in `docs/architecture.md`.
