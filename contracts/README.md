# Treasury contract

The contract behind every MuxLedger address. Payers send to `W...` addresses made
of this contract's ID and a number, and Stellar's asset contract does the rest.
The code here only decides how money leaves.

- `settle(asset)` sends everything above the reserve to the stored payout
  address. Anyone may call it.
- `refund(asset, to, amount, payment_ref)` returns money to a payer. Only the
  admin may call it, once per payment.
- `set_reserve`, `set_settlement_address`, `propose_admin` and `accept_admin`
  manage the treasury.
- `admin`, `settlement_address`, `reserve` and `refunded` are read-only.

| Error                          | Meaning                                            |
| ------------------------------ | -------------------------------------------------- |
| `1` `InvalidAmount`            | Negative reserve, or a refund that is not positive |
| `2` `NothingToSettle`          | The balance is not above the reserve               |
| `3` `AlreadyRefunded`          | This payment was refunded before                   |
| `4` `InvalidSettlementAddress` | The treasury cannot settle to itself               |
| `5` `NoPendingAdmin`           | Nobody was proposed as admin                       |

The contract is not audited and has no upgrade function.

## Build and test

Rust 1.99.1 is pinned in `rust-toolchain.toml`. You also need Stellar CLI 30.1.0.

```bash
pnpm contracts:check   # format, clippy, tests, WASM build
```

The build that `pnpm demo` deploys is committed at
[`contracts/artifacts/muxledger_treasury.wasm`](artifacts/muxledger_treasury.wasm).
Its SHA-256 is `2be877d264a1692b1931b6460474aa90e7a0e3203b4f58a363eac570a3d603e1`.
After changing the contract, run `pnpm contracts:build`, copy
`contracts/target/wasm32v1-none/release/muxledger_treasury.wasm` to
`contracts/artifacts/muxledger_treasury.wasm`, and run `pnpm demo:check`.

## Deploy your own

From the repository root:

```bash
stellar contract deploy \
  --wasm contracts/artifacts/muxledger_treasury.wasm \
  --source <key-name> --network testnet \
  -- --admin <G...> --settlement_address <G...>
```

For any asset other than XLM, such as USDC, the settlement address must hold a
trustline for it. The treasury itself needs none. Without the trustline `settle`
fails with the asset's error `13`, and the money stays in the treasury.

## Public testnet deployment

- Contract: `CBF2S5NQKKEKJJ2PO64PWBHQ6HKIFEADJFN7FDALO57KJCJPSIAHZ3Y2`
- Code upload: `d212f0e76c52ef98f42ec79f09736333b7e4427e89241ee068b3c90c6bb508a7`
- Deployment: `d877041cd2fb680dfbfdb5e3f727e6f13cd6549be02ba8e19c163f4d527f9e34`
- Reserve of 5 XLM: `8917c7584b370d5c9c07e11578b92877bd806b1ba963b7008449fc8275060073`
