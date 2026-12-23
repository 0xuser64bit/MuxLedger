# Frontend audit, 23 December 2026

Compares `3605c80` (before) with the `full-orbit` branch (after). Both are
production builds, served from the same seeded database.

## Screenshots

Before is on the left, after on the right. Data, route and window are the same.

- [customers-768.png](customers-768.png): one long amount made the whole page scroll sideways. Now only the table scrolls.
- [checkout-huge-375.png](checkout-huge-375.png): a long amount ran over the transaction link and off the card.
- [books-375.png](books-375.png): the chain bar was empty although money had arrived.
- [testnet-payment-1280.png](testnet-payment-1280.png): after only. A real testnet payment made through the page.

## Load

Chromium, 412 px wide, CPU slowed 4 times, 10 Mbit/s, 40 ms network latency and
80 ms added to each API call. Median of 3 runs on one laptop.

| Page        | JS, KB         | Server response, ms | LCP, ms        | CLS                  |
| ----------- | -------------- | ------------------- | -------------- | -------------------- |
| Landing     | 147.1 to 146.5 | 87 to 88            | 232 to 236     | 0.0013 to 0.0013     |
| Overview    | 149.2 to 151.8 | 88 to 90            | 224 to 228     | 0.0003 to 0.0005     |
| Invoices    | 149.2 to 151.8 | 87 to 88            | 228 to 224     | **0.2028 to 0.0014** |
| Invoice     | 152.6 to 155.7 | 171 to 172          | 320 to 324     | 0.0003 to 0.0007     |
| Customer    | 149.7 to 152.2 | **169 to 88**       | **308 to 232** | 0.0000 to 0.0000     |
| New invoice | 151.6 to 154.3 | 86 to 86            | 208 to 204     | 0.0003 to 0.0003     |
| Checkout    | 151.2 to 152.4 | 86 to 87            | 196 to 204     | 0.0020 to 0.0016     |

- The console and checkout pages load 1 to 3 KB more JavaScript than before.
- An invoice needs two rounds of API calls, because the customer is only known
  once the invoice has arrived.
- Opening the menu, typing an amount and choosing what to pay took 16 ms or less,
  before and after. These are lab numbers, not field data.

## Checkout states

| State           | Entered when                            | Payer sees                          | Leaves when                          |
| --------------- | --------------------------------------- | ----------------------------------- | ------------------------------------ |
| Open            | Page loads with something due           | Amount, pay buttons                 | Pay is pressed, or a payment arrives |
| Preparing       | Pay is pressed                          | What is being set up, buttons off   | Account is ready, or it fails        |
| Paying          | Account is ready                        | Waiting for the next ledger         | Confirmed, failed or unknown         |
| Matching        | Stellar confirmed the payment           | Do not pay again, after 30 s        | The invoice lists the payment        |
| Failed          | Rejected, expired or the faucet is down | The reason, buttons on              | Pay is pressed                       |
| Unknown outcome | No answer from Stellar for 30 s         | A link to the transaction           | The invoice lists it, or a retry     |
| Out of date     | Three updates in a row are lost         | "Reconnecting."                     | The next good update                 |
| Partial         | Less than the total has arrived         | What is still due                   | The rest arrives                     |
| Paid, overpaid  | The total or more has arrived           | Receipt, which takes keyboard focus | Final                                |

`e2e/resilience.spec.ts` covers broken, lost and overlapping updates, failed
payments, rejected forms, missing records and the menu. It also scans 13 pages
with axe at 320 and 1440 px. `packages/stellar/src/client.test.ts` covers
rejected, expired and unconfirmed transactions.
