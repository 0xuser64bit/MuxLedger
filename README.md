# MuxLedger

**Every invoice gets its own Stellar address, so you always know who paid.**

[Try it live](https://muxledger-sigma.vercel.app) ·
[How to run](#how-to-run) ·
[Proof on testnet](#proof-on-testnet) ·
[Limits](#limits)

![A checkout page for INV-2103. The bill is 30% filled with yellow because 90 of 300 XLM has arrived.](assets/checkout.png)

A business that gets paid on Stellar has two questions: who paid, and is all the money
there? Today it shares one address and hopes every payer copies the memo, or opens an
account per customer and guards a key for each.

With MuxLedger, each invoice has an address of its own, and all of them pay into one
contract the business controls. When money lands, the right invoice is marked paid, and
the books are compared with the balance on the chain.

**Who it is for:** businesses, marketplaces and payment companies that bill many
customers in USDC or XLM and match payments by hand today. Their customers can also pay
in USDC from Base.

**Why now:** it is built on CAP-84, which lets a contract address carry a number. That
came to Stellar with Protocol 30 in November 2026.

## Try it in one minute

No wallet and no signup.

1. Open the [live site](https://muxledger-sigma.vercel.app) and create an invoice in XLM
   or USDC.
2. Press **Pay with a free test account**. Your browser makes a testnet account and signs
   a real payment. Try paying half, or too much. A USDC invoice can also be paid **from
   Base**, which takes about a minute.
3. Watch the invoice fill once Stellar confirms, usually within 20 seconds.
4. Open the console and press **Settle now** on the Books page. You are a stranger to
   this contract and it still works, because the contract decides where the money goes.

## How it works

```text
  W... address = treasury contract + a number that belongs to one invoice
        │
        ▼
  Payer sends USDC or XLM. The asset's contract credits the treasury
  and publishes the number.
        │
        ▼
  Worker reads the event, checks its transaction, records it once.
        │
        ├──▶ invoice: unpaid, partial, paid or overpaid
        ├──▶ signed webhook to your system
        └──▶ books: received − settled − refunded = balance on chain?
```

- **Any number of addresses, one contract.** An address is made offline, costs nothing
  and works at once.
- **Books that check themselves.** If the records and the chain differ by one base unit,
  the console says so.
- **Settling needs no privileged key.** Anyone may call `settle`. The payout address is
  stored in the contract, so no server holds a key that can move money.
- **Refunds happen once.** The admin signs in their own wallet, and the contract refuses
  a second refund of the same payment.
- **Paid from Base, matched the same way.** Circle's CCTP cannot pay a `W...` address. So
  [a small contract of ours](contracts/README.md#receiver-for-payments-from-other-chains)
  receives the USDC and passes it on to the invoice in the same transaction.
- **Nothing is skipped.** If Stellar's data is missing or malformed, reading stops and
  says why. It never guesses.

![The Books page: the bar for what MuxLedger recorded and the bar for what the chain reports have the same length.](assets/books.png)

### Why not a memo, or an `M...` address?

Stellar already has muxed `M...` addresses, which add a number to a normal account. They
also say which invoice a payment is for. What differs is where the money sits:

|                           | Shared address + memo   | `M...` address          | `W...` address (MuxLedger)             |
| ------------------------- | ----------------------- | ----------------------- | -------------------------------------- |
| Who paid?                 | If the memo was copied  | The address says it     | The address says it                    |
| Where the money sits      | An account              | An account              | A contract                             |
| Who can pay it out        | Whoever signs for it    | Whoever signs for it    | Anyone, but only to the stored address |
| Refunding a payment twice | Up to your own software | Up to your own software | Refused by the contract                |

So the server that watches payments needs no key at all. The contract's admin can still
change the payout address, which is listed under [Limits](#limits).

## How to run

You need [Node.js 26](https://nodejs.org), pnpm 12.18 and free ports 3000 and 3001. No
wallet, no Rust, no accounts and no environment variables.

```bash
git clone https://github.com/0xuser64bit/MuxLedger.git
cd MuxLedger
pnpm install --frozen-lockfile
pnpm demo
```

In about a minute, `pnpm demo` deploys **your own** contracts to Stellar testnet, creates
five invoices, pays four of them from new accounts, and starts the app on
<http://localhost:3000>. It prints the operator password and a link for every transaction.

Your data stays in `.demo/`. If you come back after a week, delete that folder first,
because Stellar's public RPC will have dropped the older events.

### Check the claims

```bash
pnpm demo:check
```

This deploys a fresh contract to testnet, exits with 0 or 1, and checks that:

- the recorded payments equal the on-chain balance
- invoices end up paid, overpaid, partial and unpaid, in XLM and in Circle's testnet USDC
- a refund corrects the invoice, cannot be repeated, and cannot be made by a stranger
- a stranger can settle, and the money goes to the stored address
- every webhook arrives once, with a valid signature

Add `--base` to also pay an invoice from Base. That needs Circle, Base Sepolia and a
public bundler to be up. Add `--stablecoin` to use an issued dollar as the main asset.

```bash
pnpm verify           # format, lint, types, unit tests, builds
pnpm test:e2e         # browser tests (first: pnpm exec playwright install)
pnpm contracts:check  # contract tests and build (needs Rust and the Stellar CLI)
```

To run the parts separately, copy [`.env.example`](.env.example) to `apps/api/.env` and
[`apps/web/.env.example`](apps/web/.env.example) to `apps/web/.env.local`. Both explain
each variable. Then run `pnpm db:migrate`, `pnpm dev` and `pnpm dev:worker`. To host it
yourself, follow [Operations](docs/operations.md).

## Proof on testnet

These are the contracts and payments of the live site. The customer names are made up, and
the payments are ours. All but the wallet payments were sent from test accounts.

| What                                        | Where                                                                                                                                                                   |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Treasury contract**                       | [`CBF2S5NQKKEKJJ2PO64PWBHQ6HKIFEADJFN7FDALO57KJCJPSIAHZ3Y2`](https://stellar.expert/explorer/testnet/contract/CBF2S5NQKKEKJJ2PO64PWBHQ6HKIFEADJFN7FDALO57KJCJPSIAHZ3Y2) |
| **Receiver contract** (from Base)           | [`CDCYDH2IRMWMVTRIDNNWK7O6A2KS4OV2OQ6OZGS2VO3FV7QAIUSJCG3L`](https://stellar.expert/explorer/testnet/contract/CDCYDH2IRMWMVTRIDNNWK7O6A2KS4OV2OQ6OZGS2VO3FV7QAIUSJCG3L) |
| 120 XLM pays an invoice                     | [`dcb7b33c…c0b6`](https://stellar.expert/explorer/testnet/tx/dcb7b33c73891fa5c84fb0d906ed7b862145a5283d063a66ba7c070a9673c0b6)                                          |
| 60 XLM overpays an invoice for 48.50        | [`5707e5d8…7f0f`](https://stellar.expert/explorer/testnet/tx/5707e5d83a9f98986593c4e0485c07125325168636cf776d9e199e89e7df7f0f)                                          |
| The extra 11.50 XLM is refunded             | [`4394ed53…2fc2`](https://stellar.expert/explorer/testnet/tx/4394ed5389d2460bd1a308eab665f58d1f615358bfe9f7fa7988b0c0701c2fc2)                                          |
| A stranger settles the XLM                  | [`7af312c3…5bea`](https://stellar.expert/explorer/testnet/tx/7af312c37064f3d4b18a2c2e4e0ac6a42c9cbeb742644eb63f82e00688755bea)                                          |
| 25 USDC pays an invoice                     | [`424349ca…4198`](https://stellar.expert/explorer/testnet/tx/424349cab18b00ff6161e80f67519b826b7711b3b313bd00e1c92872efe04198)                                          |
| 25 USDC is burned on Base Sepolia           | [`0xc8ae8715…ca3f`](https://sepolia.basescan.org/tx/0xc8ae87154a4b80d76e76f84706871533772c805a39afd85f63cc930f4b4aca3f)                                                 |
| 11 seconds later it pays its invoice here   | [`e3aa559b…8e4c`](https://stellar.expert/explorer/testnet/tx/e3aa559b0d21b807c174e100c4b5493062b84c6a3c388c99421f48f046308e4c)                                          |
| A stranger settles both, 50 USDC            | [`9931005e…7d1a`](https://stellar.expert/explorer/testnet/tx/9931005ef76833d08e0316f592b0b5467882d8669a2816c7ec98d40a942d7d1a)                                          |
| Varial, a real wallet, pays 5 XLM           | [`4a634460…33ff`](https://stellar.expert/explorer/testnet/tx/4a634460f1863fbec8b35d3c1b46f4413788ecc8308fc5fb32e2a499388e33ff)                                          |
| The admin refunds it, also with Varial      | [`2070660f…bfd4`](https://stellar.expert/explorer/testnet/tx/2070660f83856af99089fe2f5d8130b09bcc8af6fa0f469b2e43b29d386bbfd4)                                          |
| Phantom, a real wallet, pays 4 USDC on Base | [`0x4c4ac87c…0687`](https://sepolia.basescan.org/tx/0x4c4ac87c819615dae1a9af13dac438aa0e63fd51ae2e31b2ade26ea16c140687)                                                 |
| 12 seconds later it pays its invoice here   | [`ee74b358…6088`](https://stellar.expert/explorer/testnet/tx/ee74b358f4b8f0a55db9cd2f26066442773eab16d5af244dc5955f3062966088)                                          |

The deployed code is what is in [`contracts/artifacts`](contracts/artifacts). The hashes to
compare are in [`contracts/README.md`](contracts/README.md#build-and-test).

## Use it from your system

One request creates an invoice and the address to pay it:

```bash
curl -X POST "$API/v1/invoices" \
  -H "authorization: Bearer $API_ACCESS_TOKEN" -H 'content-type: application/json' \
  -d '{"customerId":"…","reference":"INV-1","amountMinor":"125000000","issueAddress":true}'
```

Send your customer to `<web app>/pay/<invoice id>`, or show the address in your own page.
Amounts are strings of base units (1 XLM is `"10000000"`), so nothing is rounded.
[`docs/openapi.json`](docs/openapi.json) describes every route, and a test compares it with
what the API really sends.

Set `WEBHOOK_URL` and `WEBHOOK_SECRET` to receive `payment.received`, `invoice.paid`,
`payment.refunded` and `treasury.changed`. They are signed as
[Standard Webhooks](https://www.standardwebhooks.com) and retried for about 31 hours. Use
the `webhook-id` header to ignore repeats.

## Code

| Path                                   | What is there                                                         |
| -------------------------------------- | --------------------------------------------------------------------- |
| [`contracts`](contracts)               | The treasury and the receiver for payments from Base, in Rust         |
| [`packages/stellar`](packages/stellar) | Everything that touches the Stellar SDK: addresses, events, signing   |
| [`packages/base`](packages/base)       | Paying from Base: Circle's CCTP, browser wallets and the test account |
| [`packages/domain`](packages/domain)   | Exact amounts and invoice status                                      |
| [`apps/api`](apps/api)                 | API, chain reader and webhook sender on SQLite                        |
| [`apps/web`](apps/web)                 | Landing page, checkout and operator console                           |
| [`scripts/demo.ts`](scripts/demo.ts)   | `pnpm demo` and `pnpm demo:check`                                     |

[Architecture](docs/architecture.md) explains the design, [Security](SECURITY.md) who can
move money, and [AGENTS.md](AGENTS.md) the rules for changing the code.

## Limits

- **Testnet only, and not audited.** Do not put real money in these contracts.
- **Real wallets were tried by hand, once each:** paying and refunding with Varial (formerly
  Freighter), and paying from Base with Phantom. The automated tests use stand-ins.
- The payer's wallet must support `W...` addresses, and many do not yet. A payer on Base
  needs no Stellar wallet.
- Paying from Base works for Circle's USDC only, and a refund goes to an address on
  Stellar. A throwaway testnet account pays the fee on Stellar. On mainnet somebody has to.
- One business, one contract and one operator password per deployment. No user roles.
- The payout account needs a trustline for every asset except XLM. Until it has one,
  settling is refused and the money stays in the contract.
- One admin key can change the payout address at once. A production version needs a delay
  and a multi-signature admin.
- Some assets let their issuer claw funds back, also from this contract. The books record
  it, but nothing prevents it.
- Stellar's public RPC keeps events for about seven days. A worker that is offline for
  longer stops with an error and needs an archive to catch up.

[MIT](LICENSE)
