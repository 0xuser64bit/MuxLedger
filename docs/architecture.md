# Architecture

MuxLedger answers two questions for a business that takes payments on Stellar:
who paid, and is all the money there? The chain is the only source of truth for
money. The database adds what the chain does not know: which invoice an address
belongs to, and what was owed.

```text
 Payer's browser                Operator's browser
   │ signs payment                │ signs refund (admin wallet)
   │                              │ signs settle (any account)
   ▼                              ▼
 Stellar testnet ◀────────────────┘
   │  asset contract credits the treasury and emits transfer events
   ▼
 worker ── verifies ──▶ SQLite ◀── API ◀── web server ◀── browsers
   │
   └── signed webhooks ──▶ your system
```

## Addresses

A CAP-84 `W...` address is a contract ID plus a `u64`. The Stellar Asset
Contract credits the contract and reports the `u64` as `to_muxed_id` in its
transfer event. An address has no balance of its own.

The API draws the `u64` from a secure random source, checks it is unused, and
stores it. Nothing is written to the chain. Random numbers mean an address does
not reveal how many invoices came before it.

## The treasury contract

Deposits need no code. The contract exists to decide how money leaves.

| Function                                 | Who may call it | Why                                                     |
| ---------------------------------------- | --------------- | ------------------------------------------------------- |
| `settle(asset)`                          | Anyone          | The caller chooses neither the recipient nor the amount |
| `refund(asset, to, amount, payment_ref)` | Admin           | Works once per payment. `to` may be a muxed address     |
| `set_reserve(asset, amount)`             | Admin           | Keeps some money back so refunds need no top-up         |
| `set_settlement_address(address)`        | Admin           | Changes where settlements go                            |
| `propose_admin`, `accept_admin`          | Admin, then new | A mistyped address cannot lock the treasury             |

`payment_ref` is the SHA-256 of the payment's event ID. The contract cannot look
up events, so it does not check that the payment exists or that the refund is
smaller. It guarantees only that one reference is used once. The console limits
the amount to what was paid.

Contract error codes, build steps and deployment details are in
[`contracts/README.md`](../contracts/README.md).

## Payments from Base

Circle's CCTP burns USDC on one chain and mints it on another. It mints to plain
contract addresses only, so it cannot pay a `W...` address by itself. The contract
`muxledger-cctp-receiver` closes that gap:

```text
 Payer on Base ── burns USDC, with the invoice's number in the message
        │
        ▼
 Circle signs that it was burned
        │
        ▼
 Anyone ── receive(message, signature) ──▶ receiver contract on Stellar
        Circle mints the USDC to it, and it sends the USDC on to the
        treasury's W... address with that number, in the same transaction
```

- **It needs no trust.** The treasury is fixed when the receiver is deployed, and it
  has no admin. Whoever calls `receive` chooses neither the recipient nor the amount.
  Circle's contract checks the signature and accepts each message once.
- **Only the receiver may deliver.** The burn names it as the destination caller.
  Otherwise anybody could have the USDC minted to it without passing it on.
- **A number that cannot be read does not stop the money.** It goes to the treasury
  without a number and shows as money without an owner.
- **The worker needs no change.** It sees a transfer to the invoice's address.

The payer's browser does the work: it asks the receiver which treasury it serves,
burns, waits for Circle, and delivers with a throwaway testnet account. Circle takes
0.013% and rounds it down, so the burn is just large enough for the invoice to be paid
exactly. Between the burn and the delivery the money exists only as that burn. The page
stores its transaction hash, and offers to finish it instead of paying again.

The free test account on Base gets its USDC from a Stellar test account, also through
Circle, and pays Base's fees in USDC through Circle's paymaster.

## Reading the chain

The worker is the only process that writes payments. It reads every accepted asset
in a loop of its own, with its own cursor, so an asset that cannot be read does not
hold up the others. For each of them:

1. Ask the RPC for the newest and oldest ledgers it has. If the next ledger to
   read is older than that, stop with `INGESTION_RETENTION_GAP`.
2. Fetch the asset transfers that touch the treasury, and the treasury's own
   events, from the next ledger up to the newest, less a confirmation lag. This
   goes 1,000 ledgers at a time. The RPC may read fewer than asked without saying
   so, so its cursor, not the end of the request, says how far it got.
3. Decode strictly. A transfer that involves the treasury and does not have the
   expected shape stops the scan. Zero-value transfers are valid and carry no
   money, so they are skipped. Anyone can send one, and it must not stop the
   worker. A transfer from the asset's issuer is announced as `mint` and one to
   the issuer as `burn`; both are read like any other transfer. A `clawback` is
   recorded as a movement of its own.
4. Check with `getTransaction` that the transaction succeeded in that ledger.
5. In one database transaction, write the payment, its webhook, and an
   `invoice.paid` webhook if this payment completed the invoice. The event ID is
   the primary key, so reading a ledger twice changes nothing.
6. Read the treasury's balance for the books, and who controls it, where it pays
   out and its reserve. If one of these changed, send `treasury.changed`.
7. Store the balance and move the cursor in one write, past only those ledgers
   whose events are all stored. A long catch-up keeps what it has already read.

A payment to an unknown number is kept and shown as having no owner. Transfers
that leave the treasury, or arrive without a number, are kept as movements.

## Books that prove themselves

```text
payments + deposits without a number − settled − refunded − clawed back = balance on chain
```

A balance changes while the worker is reading, so comparing the two at any moment
would raise false alarms. The chain says in which ledger a balance last changed.
If the worker has read past that ledger, both sides describe the same history and
must be equal to the base unit. If it has not, the answer is `catching_up`, not
`mismatch`.

| Status        | Meaning                                               |
| ------------- | ----------------------------------------------------- |
| `balanced`    | Equal, and verified through the ledger shown          |
| `catching_up` | The balance changed in a ledger that is not read yet  |
| `mismatch`    | Same history, different totals. Someone needs to look |
| `unchecked`   | The chain has not been asked yet                      |

## Invoice status

Status is worked out when asked for, never stored. A refund lowers what an
invoice received, so refunding the excess turns `overpaid` into `paid`. Amounts
are `i128` base units kept as decimal strings and added with `bigint`, also
inside SQLite.

## Webhooks

Events sit in a table that is written together with the payment, so an event
exists if and only if the payment does. A dispatcher in the worker sends them,
signs them as Standard Webhooks specifies, and tries eight times over about 31
hours. Redirects are not followed. An operator can queue one that gave up again. It
keeps its ID, so the receiver can recognize it.

## Web app

The Next.js server holds the API token. Browsers get an `HttpOnly` signed session
cookie, or nothing at all on public pages.

- **Checkout** (`/pay/:id`) is public. The random invoice ID is the secret in the
  link. The page shows the amount, address and payments, not the customer.
- **Sandbox**: with `SANDBOX_ENABLED=true`, the landing page can create invoices
  under one shared customer, up to 10 per visitor in 10 minutes and 5,000 in all.
- **Signing** happens in the browser with a wallet or a throwaway testnet account
  kept in the tab's session storage. The server never sees a Stellar key.
- **Scripts** run only with a nonce that `src/proxy.ts` makes for each request.
  That is why no page is prerendered.
- **Read-only demo** (`/demo`): every server action that writes rejects this
  session. Settling still works, because it needs no permission from anyone.

## Noticing trouble

The worker proves it is alive by moving its cursor. `GET /health/worker` answers
503 when the cursor has stood still for two minutes, for any reason, because then
payments are not being read. The web app's `/api/health` passes this on, so one
public address covers all three programs. [Operations](operations.md) lists the
metrics, alerts and repairs.

The API and worker never migrate the database themselves. They refuse to start if
it is behind, so a release cannot half work.

## Working rules

- Money is a canonical decimal string of base units or a `bigint`, never a
  `number`. The `u64` in an address is a decimal string too.
- Only `packages/stellar` imports `@stellar/stellar-sdk`, and only `packages/base`
  imports `viem`. Browser code uses `@muxledger/stellar/client`.
- The server holds no Stellar keys. Payments, settlements and refunds are signed
  in the browser.
- The worker may stop but never skip. Advance the cursor only after every event
  in the range is recorded.
- A payment, its effect on an invoice and its webhook are written in one
  transaction.
- In the web app, yellow (`--money`) means money confirmed on Stellar and nothing
  else.

## Choices worth knowing

- **SQLite, one worker.** Enough for one business, and `pnpm demo` needs no
  database server. Several workers would need a lock on the cursor.
- **Polling.** The RPC has no push. A poll every five seconds is about as often
  as a ledger closes.
- **A new contract instead of upgrades.** The treasury has no upgrade function,
  so its rules cannot change under a payer. Moving means a new address base.
