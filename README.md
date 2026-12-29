# MuxLedger

**Give every invoice its own Stellar address, and prove the books match the chain.**

[Try it live](https://muxledger-sigma.vercel.app) (no wallet, no signup) ·
[How to run](#how-to-run) ·
[Proof on testnet](#proof-on-testnet) ·
[Limits](#limits)

![A checkout page for INV-2103. The bill is 30% filled with yellow because 90 of 300 XLM has arrived.](assets/checkout.png)

A business that takes payments on Stellar has to answer two questions: who paid,
and is all the money there? Today it can share one address and hope every payer
copies the memo, or open an account per customer and guard a key for each.

MuxLedger gives each invoice its own address. They all pay into one contract the
business controls. When money lands, the right invoice is marked paid, and the
total is compared with the balance the chain reports.

**Who it is for:** businesses, marketplaces and payment companies that bill many
customers in USDC, XLM or another Stellar asset and reconcile by hand today. Their
customers can also pay in USDC from Base.

## Try it in one minute

1. Open the [live site](https://muxledger-sigma.vercel.app) and create an invoice
   in XLM or USDC.
2. Press **Pay with a free test account**. Your browser makes a testnet account
   and signs a real payment. For USDC it first buys some with free XLM, on
   Stellar's own exchange. Try paying half, or too much.
   A USDC invoice can also be paid **from Base**: choose it under "Pay from". The
   test account needs no wallet or faucet there either, and takes about a minute.
3. Watch the invoice fill once Stellar confirms, usually within 20 seconds.
4. Open the console and press **Settle now** on the Books page. You are a
   stranger to this contract, and it still works, because the contract decides
   where the money goes.

## How it works

```text
  W... address = treasury contract + a number that belongs to one invoice
        │
        ▼
  Payer sends USDC or XLM. The asset's contract credits the treasury and
  publishes the number (CAP-84, live since Protocol 30).
        │
        ▼
  Worker reads the event, checks its transaction, records it once.
        │
        ├──▶ invoice: unpaid, partial, paid or overpaid
        ├──▶ signed webhook to your system
        └──▶ books: received − settled − refunded = balance on chain?
```

- **One contract, any number of addresses.** An address is made offline. It
  costs nothing and works at once.
- **Books that check themselves.** After every read, the worker asks the chain
  for the treasury's balance. If it differs from the recorded payments by one
  base unit, the console says so.
- **Several assets, never added up.** One treasury takes USDC and XLM side by
  side. Each has its own reader, totals and books. A payment in one asset cannot
  pay an invoice in the other.
- **Paid from another chain, matched the same way.** A payer on Base burns USDC
  there through Circle's CCTP, with the invoice's number in the message. Circle's
  own forwarder cannot pay a `W...` address, so a small contract of ours
  [receives the USDC](contracts/README.md#receiver-for-payments-from-other-chains)
  and passes it on to that address in the same transaction. From there it is a
  payment like any other. If the payer closes the page halfway, it offers to finish
  the payment when they come back.
- **Settling needs no key.** Anyone may call `settle`. The payout address is
  stored in the contract, so no server has to hold a key that can move money.
- **Refunds happen once.** The admin signs a refund in their own wallet, and the
  contract refuses a second one for the same payment.
- **Nothing is skipped.** If Stellar's data is missing or malformed, reading
  stops and says why. It never guesses.

![The Books page: the bar for what MuxLedger recorded and the bar for what the chain reports have the same length.](assets/books.png)

## How to run

You need [Node.js 26](https://nodejs.org) and pnpm 12.18. No wallet, no Rust, no
accounts and no configuration.

```bash
git clone https://github.com/0xuser64bit/MuxLedger.git
cd MuxLedger
pnpm install --frozen-lockfile
pnpm demo
```

In about a minute, `pnpm demo` deploys **your own** treasury contract to Stellar
testnet, and the one that receives payments from Base, creates five invoices, pays four of them from new accounts, one in
Circle's testnet USDC, sends one payment to an address nobody issued, and starts
the app on
<http://localhost:3000>. It prints a link for every transaction and the operator
password. It needs ports 3000 and 3001. Your data stays in `.demo/`. If you come
back after a week, remove that folder first, because Stellar's public RPC will
have dropped the older events.

### Check the claims

```bash
pnpm demo:check
```

This runs against testnet with a fresh contract and checks that:

- the recorded payments equal the on-chain balance
- invoices end up paid, overpaid, partial and unpaid
- an invoice in Circle's testnet USDC is paid and settled, with books of its own
- a refund corrects the invoice, cannot be repeated, and cannot be made by a stranger
- a stranger can settle, and the money goes to the stored address
- every webhook arrives once with a valid signature

`pnpm demo:check --stablecoin` does the same with a dollar it issues for the run as
the main asset. It also checks a payment from the asset's own issuer, and that
settling waits until the payout account accepts the asset.

`pnpm demo:check --base` also pays an invoice with USDC that is on Base Sepolia. It
moves the USDC there first, burns it, has Circle sign that, and delivers it on
Stellar. This needs Circle, Base and a public bundler to be up, so it is not part of
the plain check.

The offline checks:

```bash
pnpm verify           # format, lint, types, unit tests, builds
pnpm test:e2e         # browser tests (first: pnpm exec playwright install)
pnpm contracts:check  # contract tests and WASM build (needs Rust and the Stellar CLI)
```

### Environment variables

`pnpm demo` sets everything. To run the parts yourself, copy
[`.env.example`](.env.example) to `apps/api/.env` and
[`apps/web/.env.example`](apps/web/.env.example) to `apps/web/.env.local`. Both
files explain each variable. Then:

```bash
pnpm db:migrate
pnpm db:seed:demo   # optional: records from the public treasury below
pnpm dev            # API on 3001, web on 3000
pnpm dev:worker     # reads the chain when INGESTION_ENABLED=true
```

### Deploy the API and worker

`docker-compose.deploy.yml` runs the API and worker against `./data`. Copy
`.env.example` to `.env` in this directory and set:

- `API_ACCESS_TOKEN` to a secret of your own
- `STELLAR_CONTRACT_ID` to [your own treasury](contracts/README.md#deploy-your-own).
  The example names ours, and money sent there is not yours
- `INGESTION_ENABLED=true` and `INGESTION_START_LEDGER` to the ledger of its
  deployment, or no payment is ever read

Then:

```bash
docker compose -f docker-compose.deploy.yml build
docker compose -f docker-compose.deploy.yml run --rm api node dist/db/migrate-cli.js
docker compose -f docker-compose.deploy.yml up -d
```

`./data` must be writable by user 1000. [Operations](docs/operations.md) has the
whole procedure, and covers releases, rollback, backups, monitoring and repair.

`apps/web` is a standard Next.js app. Build it with
`pnpm --filter @muxledger/web build` and start it with
`pnpm --filter @muxledger/web start`, using the variables in
[`apps/web/.env.example`](apps/web/.env.example).

### Working on the code

The invariants that are easy to break are listed in
[Architecture](docs/architecture.md#working-rules). [Contributing](CONTRIBUTING.md)
says what to run before a pull request, and [Launch readiness](LAUNCH_READINESS.md)
what has been checked and what has not.

## Proof on testnet

The live site uses this treasury. Every hash opens on Stellar Expert.

| What                         | Where                                                                                                                                                                   |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Treasury contract            | [`CBF2S5NQKKEKJJ2PO64PWBHQ6HKIFEADJFN7FDALO57KJCJPSIAHZ3Y2`](https://stellar.expert/explorer/testnet/contract/CBF2S5NQKKEKJJ2PO64PWBHQ6HKIFEADJFN7FDALO57KJCJPSIAHZ3Y2) |
| Deployment                   | [`d877041c…9e34`](https://stellar.expert/explorer/testnet/tx/d877041cd2fb680dfbfdb5e3f727e6f13cd6549be02ba8e19c163f4d527f9e34)                                          |
| INV-2101, 120 XLM, paid      | [`dcb7b33c…c0b6`](https://stellar.expert/explorer/testnet/tx/dcb7b33c73891fa5c84fb0d906ed7b862145a5283d063a66ba7c070a9673c0b6)                                          |
| INV-2102, 60 of 48.50 XLM    | [`5707e5d8…7f0f`](https://stellar.expert/explorer/testnet/tx/5707e5d83a9f98986593c4e0485c07125325168636cf776d9e199e89e7df7f0f)                                          |
| Refund of the extra 11.50    | [`4394ed53…2fc2`](https://stellar.expert/explorer/testnet/tx/4394ed5389d2460bd1a308eab665f58d1f615358bfe9f7fa7988b0c0701c2fc2)                                          |
| Settlement by a stranger     | [`7af312c3…5bea`](https://stellar.expert/explorer/testnet/tx/7af312c37064f3d4b18a2c2e4e0ac6a42c9cbeb742644eb63f82e00688755bea)                                          |
| Payment to an unknown number | [`5e63bbaa…5311`](https://stellar.expert/explorer/testnet/tx/5e63bbaab9699711a25532e464202c7c31ddcc45242d9961a256ab18cc125311)                                          |
| TRY-3DUXHV, 25 USDC, paid    | [`424349ca…4198`](https://stellar.expert/explorer/testnet/tx/424349cab18b00ff6161e80f67519b826b7711b3b313bd00e1c92872efe04198)                                          |

And an invoice for 25 USDC on the same treasury, paid from Base on the live site. It was
paid on Stellar 11 seconds after the USDC was burned on Base:

| What                      | Where                                                                                                                                                                   |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Receiver contract         | [`CDCYDH2IRMWMVTRIDNNWK7O6A2KS4OV2OQ6OZGS2VO3FV7QAIUSJCG3L`](https://stellar.expert/explorer/testnet/contract/CDCYDH2IRMWMVTRIDNNWK7O6A2KS4OV2OQ6OZGS2VO3FV7QAIUSJCG3L) |
| Burned on Base Sepolia    | [`0xc8ae8715…ca3f`](https://sepolia.basescan.org/tx/0xc8ae87154a4b80d76e76f84706871533772c805a39afd85f63cc930f4b4aca3f)                                                 |
| TRY-4QM9Z3, 25 USDC, paid | [`e3aa559b…8e4c`](https://stellar.expert/explorer/testnet/tx/e3aa559b0d21b807c174e100c4b5493062b84c6a3c388c99421f48f046308e4c)                                          |

A test account with no rights over the treasury then settled both USDC payments,
[50 USDC in one transaction](https://stellar.expert/explorer/testnet/tx/9931005ef76833d08e0316f592b0b5467882d8669a2816c7ec98d40a942d7d1a).

Refunds and settlements in Circle's testnet USDC, on a treasury of its own:

| What                         | Where                                                                                                                           |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Treasury contract            | [`CCQ3QBT3…XHLWZ`](https://stellar.expert/explorer/testnet/contract/CCQ3QBT3CBJ3SCNMK56NWUAIKNADQEJ2WLSMD7PNKHJCEFJ4US7XHLWZ)   |
| INV-2101, 1.20 USDC, paid    | [`edeb47a6…3a0e`](https://stellar.expert/explorer/testnet/tx/edeb47a6fef28d2b6e41d0f97c840a75361e52d6363b1c095cfc969431553a0e)  |
| INV-2102, 0.60 of 0.485 USDC | [`20318955…4574`](https://stellar.expert/explorer/testnet/tx/20318955c49b62649bba9f0cee502c315f8899466a1f4c0fb174c4647ce34574)  |
| Refund of the extra 0.115    | [`f8a785e3…22b4e`](https://stellar.expert/explorer/testnet/tx/f8a785e33a6a5747fe4b56d7c9127534393e8fbabf5afc0eff0f4bfb0dc22b4e) |
| Settlement by a stranger     | [`0eaea9a7…0968`](https://stellar.expert/explorer/testnet/tx/0eaea9a749d6cf50c9e66d8a10ed58e4a30206de88ca40a6601b438d15810968)  |

![The Books page of another USDC run: 7 received, 2 settled, 5 refunded, and the books match the chain.](assets/books-usdc.png)

The customer names are made up. The payments are ours, sent from test accounts to
show the product. The contract's code hash is
`2be877d264a1692b1931b6460474aa90e7a0e3203b4f58a363eac570a3d603e1`, the same as
[`contracts/artifacts/muxledger_treasury.wasm`](contracts/artifacts/muxledger_treasury.wasm).
The receiver's is `a0072e489bbae24feda0d8c4a2c7be2687c95a536b4edfa11f8da22b73988a26`, the same as
[`contracts/artifacts/muxledger_cctp_receiver.wasm`](contracts/artifacts/muxledger_cctp_receiver.wasm).

## Webhooks

Set `WEBHOOK_URL` and `WEBHOOK_SECRET` on the API and worker to receive
`payment.received`, `invoice.paid`, `payment.refunded` and `treasury.changed`. An
event is saved in the same database transaction as the change it describes, then
retried for about 31 hours. One that gave up can be sent again from the Books
page. Signatures follow [Standard Webhooks](https://www.standardwebhooks.com),
so its libraries can verify them:

```ts
import { Webhook } from 'standardwebhooks';

const event = new Webhook(process.env.WEBHOOK_SECRET).verify(rawBody, request.headers);
```

Delivery is at least once. Use the `webhook-id` header to ignore repeats.

## API

An invoice and the address to pay it take one request:

```bash
curl -X POST "$API/v1/invoices" \
  -H "authorization: Bearer $API_ACCESS_TOKEN" -H 'content-type: application/json' \
  -d '{"customerId":"…","reference":"INV-1","amountMinor":"125000000","issueAddress":true}'
```

Add `"assetContractId"` to bill in another asset that the deployment accepts. Send
your customer `<web app>/pay/<invoice id>`, or put the address in your own page.

[`docs/openapi.json`](docs/openapi.json) describes the routes and webhooks in the
OpenAPI format. A test compares it with what the API really sends.

Every `/v1` route needs `Authorization: Bearer <API_ACCESS_TOKEN>`. Amounts are
strings of base units (1 XLM is `"10000000"`), so nothing is rounded.

| Routes                                              | What they do                                            |
| --------------------------------------------------- | ------------------------------------------------------- |
| `/v1/customers`, `/v1/invoices`, `/v1/destinations` | Create, list and show customers, invoices and addresses |
| `GET /v1/payments`                                  | List payments by invoice, customer, address or no owner |
| `GET /v1/checkout/:id`                              | What a payer may see of an invoice                      |
| `GET /v1/books`                                     | Compare one asset's records with the chain              |
| `GET /v1/webhooks/deliveries`, `POST …/:id/retry`   | List webhooks, send one again that gave up              |
| `GET /v1/status`, `GET /v1/metrics`                 | How far the chain has been read, metrics for Prometheus |
| `GET /v1/operator/*`                                | Search, totals and exports for the console              |
| `GET /health`, `GET /ready`, `GET /health/worker`   | Public probes                                           |

## Code

| Path                                   | What is there                                                                            |
| -------------------------------------- | ---------------------------------------------------------------------------------------- |
| [`contracts`](contracts)               | The treasury and the receiver for other chains, in Rust, with tests and deployment notes |
| [`packages/stellar`](packages/stellar) | Everything that touches the Stellar SDK: addresses, events, signing                      |
| [`packages/base`](packages/base)       | Paying from Base: Circle's CCTP, browser wallets and the test account                    |
| [`packages/domain`](packages/domain)   | Exact amounts and invoice status                                                         |
| [`apps/api`](apps/api)                 | API, chain reader and webhook sender on SQLite                                           |
| [`apps/web`](apps/web)                 | Landing page, checkout and operator console                                              |
| [`scripts/demo.ts`](scripts/demo.ts)   | `pnpm demo` and `pnpm demo:check`                                                        |

[Architecture](docs/architecture.md) explains the design decisions.
[Security](SECURITY.md) covers the threat model and invariants.

## Limits

- **Testnet only, and not audited.** Do not put real money in this contract.
- One business and one contract per deployment. There is one operator password and
  there are no user roles.
- The payer's wallet must support `W...` addresses. Many do not yet. A payer on Base
  needs no Stellar wallet at all.
- Before an asset other than XLM can be settled, the payout account must add a
  trustline for it. Until then settling is refused and the money stays in the
  contract.
- Paying and refunding with the Varial wallet (formerly Freighter) was tested on
  testnet with a stand-in that speaks its message format, not with the extension
  itself.
- Paying from Base works for Circle's USDC only. The payer's browser delivers the
  payment on Stellar with a throwaway testnet account; on mainnet somebody has to pay
  that fee. The console names Circle as the sender, not the payer's address on Base,
  and a refund goes to an address on Stellar.
- The path with a browser wallet on Base was tested with a stand-in, not with a real
  wallet. The test account on Base was used for every payment shown here.
- Some assets let their issuer claw funds back, also from this contract. The books
  record it, but nothing prevents it.
- Changing the payout address takes effect at once. A production version should
  add a delay and a multi-signature admin.
- Stellar's public RPC keeps events for about seven days. A worker that is
  offline for longer stops with an error and needs an archive to catch up.

Found a security problem? See [SECURITY.md](SECURITY.md).

[MIT](LICENSE)
