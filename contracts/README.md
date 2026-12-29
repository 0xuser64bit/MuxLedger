# Contracts

- [Treasury](#treasury): holds the money of every invoice.
- [Receiver for payments from other chains](#receiver-for-payments-from-other-chains):
  passes USDC from Base on to an invoice's address.

Neither is audited, and neither has an upgrade function.

## Treasury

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

## Receiver for payments from other chains

Circle's CCTP cannot mint to a `W...` address. The payer has the USDC minted to this
contract instead, with the invoice's number as eight bytes of hook data, and it sends
the USDC on to the treasury with that number.

- `receive(message, attestation)` delivers a burn that Circle signed and returns the
  amount. Anyone may call it.
- `sweep(asset)` passes on a balance that arrived in any other way. Anyone may call it.
- `treasury()` is read-only. The treasury is set when the contract is deployed and
  cannot be changed. There is no admin.

| Error                 | Meaning                                              |
| --------------------- | ---------------------------------------------------- |
| `1` `InvalidMessage`  | Too short to be a CCTP burn message                  |
| `2` `UnknownToken`    | Circle does not bring the burned token to Stellar    |
| `3` `NothingReceived` | The message minted nothing here, or nothing to sweep |
| `4` `InvalidTreasury` | The treasury must be a contract                      |

Circle's contract fails with `6908` when a message was already delivered. The payer in
the `Received` event is what the message says. Use it as information, not as proof.

## Build and test

Rust 1.99.1 is pinned in `rust-toolchain.toml`. You also need Stellar CLI 30.1.0.

```bash
pnpm contracts:check   # format, clippy, tests, WASM build
```

The builds that `pnpm demo` deploys are committed in [`artifacts`](artifacts):

| File                           | SHA-256                                                            |
| ------------------------------ | ------------------------------------------------------------------ |
| `muxledger_treasury.wasm`      | `2be877d264a1692b1931b6460474aa90e7a0e3203b4f58a363eac570a3d603e1` |
| `muxledger_cctp_receiver.wasm` | `a0072e489bbae24feda0d8c4a2c7be2687c95a536b4edfa11f8da22b73988a26` |

After changing a contract, run `pnpm contracts:build`, copy its file from
`contracts/target/wasm32v1-none/release/` to `contracts/artifacts/`, and run
`pnpm demo:check --base`. CI fails while the two differ.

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

To take USDC from Base as well, deploy the receiver for that treasury. The other two
addresses are Circle's contracts on Stellar testnet:

```bash
stellar contract deploy \
  --wasm contracts/artifacts/muxledger_cctp_receiver.wasm \
  --source <key-name> --network testnet \
  -- --treasury <C...> \
  --message_transmitter CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY \
  --token_messenger CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP
```

## Public testnet deployment

The treasury:

- Contract: `CBF2S5NQKKEKJJ2PO64PWBHQ6HKIFEADJFN7FDALO57KJCJPSIAHZ3Y2`
- Code upload: `d212f0e76c52ef98f42ec79f09736333b7e4427e89241ee068b3c90c6bb508a7`
- Deployment: `d877041cd2fb680dfbfdb5e3f727e6f13cd6549be02ba8e19c163f4d527f9e34`
- Reserve of 5 XLM: `8917c7584b370d5c9c07e11578b92877bd806b1ba963b7008449fc8275060073`

The receiver that serves it:

- Contract: `CDCYDH2IRMWMVTRIDNNWK7O6A2KS4OV2OQ6OZGS2VO3FV7QAIUSJCG3L`
- Code upload: `32080129a0c68cc922af16a2f1e23186254e935ab5169f3140561bbd9ad461c1`
- Deployment: `26f642c86bb1e23bbd0e1063488980468e188ca1dd55dda9fa4b7553ee62dc18`
