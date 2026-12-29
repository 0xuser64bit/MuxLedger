# Changelog

What users and operators will notice. MuxLedger runs on Stellar testnet only.

## Unreleased

**Operators:** update the API and worker before the web app. There is no migration.
Taking USDC next to XLM is off until you set it up, see
[Add an asset](docs/operations.md#add-an-asset), and so is paying from Base, see
[Take payments from Base](docs/operations.md#take-payments-from-base). The metrics `muxledger_books_*` now
carry an `asset` label.
Transfers that an older worker passed over are not read again. If you bill in an
asset whose issuer paid you, the books stay at `mismatch` by that amount.

### Added

- One deployment bills in several assets. Invoices, books, settlements, refunds and
  totals are kept apart for each, and amounts in different assets are never added up.
  Set `STELLAR_MORE_ASSET_CONTRACT_IDS` on the API and `MORE_ASSETS` on the web app.
- An invoice in USDC is payable in one click without a wallet. The free test account
  buys the exact amount with its XLM on Stellar's own exchange, then pays.
- A USDC invoice can be paid from Base. The payer burns USDC there through Circle's
  CCTP, and a new contract passes it on to the invoice's address on Stellar. It works
  with a browser wallet, or with a free test account that needs no wallet, faucet or
  ETH. A payment that was interrupted can be finished later. Set `CCTP_RECEIVER_ID` on
  the web app.
- The console names Circle as the sender of such a payment, and does not suggest its
  contract as the address for a refund.
- `POST /v1/invoices` and `GET /v1/books` take `assetContractId`. Totals come as
  `byAsset`, and `GET /v1/status` lists every asset under `streams`. The older fields
  stay, and count the main asset only.
- The webhooks `invoice.paid` and `treasury.changed` name the asset. With several
  assets, a change of admin or payout address is announced once for each.
- `pnpm demo` and `pnpm demo:check` include an invoice in Circle's testnet USDC.
  `--stablecoin` runs the check with an issued dollar as the main asset, and `--base`
  adds a payment from Base.
- The books record money that the asset's issuer claws back, as `clawedBackMinor`
  and the movement kind `clawback` in `GET /v1/books`. It was a mismatch before.
- `GET /v1/customers`, `/v1/invoices` and `/v1/destinations` take `limit` and
  `offset`, as `/v1/payments` does. Without them they still return everything.

### Fixed

- A payment sent by the asset's own issuer is credited to its invoice, and a
  settlement or refund to the issuer is recorded. The asset contract announces
  both under other names (`mint`, `burn`), which the worker did not ask for, so
  the invoice stayed unpaid and the books stopped matching.
- A refund to one of the treasury's own addresses is refused before signing. The
  contract accepts it, the payer gets nothing, and the payment cannot be refunded
  again.
- Refunding from a wallet account that is not the admin is refused before signing,
  with the reason. It used to fail on Stellar, which cost a fee and explained
  nothing.
- A payment never counts toward an invoice in another asset. It did, unit for unit,
  if a deployment was pointed at another asset and kept its database.
- A webhook that the receiver accepted is not sent again when the connection breaks
  right after its answer.
- An amount with a comma, like 1,000, is answered with how to write it. The message
  was about decimal places.
- When the payout account, or the account to refund, has no trustline for the
  asset, the message says so and where the money is. It was a bare error code.
- The checkout offers the free test account only for invoices in XLM or USDC, which
  it can pay.
- The opening of the landing page takes about three seconds on every computer. It
  counted frames, so where few are drawn it hid the words and the form for much longer.

### Changed

- The landing page draws four real testnet payments as 34,525 grains of 0.01 XLM
  that move through every section: they pour through one contract, sort into
  invoices, balance the books, spell out an address, leave as the real settlement
  and refund, and fill the window at the end. Without WebGL, or with reduced
  motion, the page holds still.

## 25 December 2026

**Operators:** back up, then update the API and worker and run migration `0008`
before the web app. See [Release](docs/operations.md#release).

### Added

- The Books page shows who controls the treasury, where it pays out, its reserve,
  and what can be settled now. The webhook `treasury.changed` reports a change.
- Payments and invoices can be exported as CSV, with the filters on screen.
- Webhooks that gave up can be listed and sent again.
- `POST /v1/invoices` takes `issueAddress` and answers with the address to pay.
- `/api/health`, `/health/worker` and `/v1/metrics` for monitoring, and a health
  check for the worker container.
- An [API reference](docs/openapi.json) and an
  [operations guide](docs/operations.md).
- `robots.txt`, a sitemap and a web app manifest. `SITE_URL` sets the public
  address outside Vercel.

### Changed

- New invoices in the console get their address at once.
- The API and worker refuse to start on a database that is not migrated.
- Backups are checked before they are reported as done, and are one file.
- Requests are logged with their route instead of their address, which contained
  the ID that opens a checkout.
- A checkout shows what was refunded.
- The web server logs failed API requests and unhandled errors as JSON.

### Fixed

- Paying with a free test account no longer fails when the public testnet faucet
  turns down one request.
- `pnpm db:backup <file>` ignored the file name and wrote to a file called `--`.

### Security

- Pages run only scripts with a nonce made for each request.
- Limits on sign-ins and test invoices can no longer be avoided with a forged
  `X-Forwarded-For` header. The updates a checkout page asks for are limited too.
- Updated `axios`, `semver` and `esbuild` for known vulnerabilities.

## 23 December 2026

The first public version on testnet: an address for every invoice, a public
checkout, an operator console, refunds, settling by anyone, signed webhooks, and
books that are compared with the chain.
