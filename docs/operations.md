# Operations

How to deploy, watch, back up and repair one MuxLedger installation. The API and
worker run from [`docker-compose.deploy.yml`](../docker-compose.deploy.yml)
against one SQLite file in `./data`. The web app runs on any Next.js host.

In this document, `dc` means:

```bash
alias dc='docker compose -f docker-compose.deploy.yml'
```

- [First deployment](#first-deployment)
- [Release](#release)
- [Roll back](#roll-back)
- [Back up and restore](#back-up-and-restore)
- [Monitoring](#monitoring)
- [When something is wrong](#when-something-is-wrong)
- [Add an asset](#add-an-asset)
- [Take payments from Base](#take-payments-from-base)
- [Use another contract or main asset](#use-another-contract-or-main-asset)
- [Change a secret](#change-a-secret)
- [Manage the contract](#manage-the-contract)

## First deployment

1. Deploy your own treasury contract, as described in
   [`contracts/README.md`](../contracts/README.md#deploy-your-own). Write down the
   ledger of the deployment.
2. Copy `.env.example` to `.env`. Set at least:

   | Variable                    | Value                                                      |
   | --------------------------- | ---------------------------------------------------------- |
   | `API_ACCESS_TOKEN`          | `openssl rand -hex 32`                                     |
   | `STELLAR_CONTRACT_ID`       | Your treasury                                              |
   | `STELLAR_ASSET_CONTRACT_ID` | The asset contract of the token you bill in                |
   | `INGESTION_ENABLED`         | `true`                                                     |
   | `INGESTION_START_LEDGER`    | The ledger of the deployment, at most about seven days old |

   To bill in more assets, see [Add an asset](#add-an-asset).

3. Create the data directory for the user in the container, then migrate and
   start:

   ```bash
   mkdir -p data && sudo chown 1000:1000 data
   dc build
   dc run --rm api node dist/db/migrate-cli.js
   dc up -d --wait
   ```

4. Put a reverse proxy with HTTPS in front of `127.0.0.1:4410`. The container
   listens on this machine only.
5. Deploy `apps/web` with the variables in
   [`apps/web/.env.example`](../apps/web/.env.example). It also needs HTTPS: in
   production the session cookie is `Secure`.

   Run it behind a proxy that sets `X-Forwarded-For`, as Vercel does. The limits on
   sign-ins, test invoices and checkout requests count per address, and use the
   last address in that header. They are kept in memory, so each server instance
   counts for itself.

6. Open `/api/health` on the web app. It should answer `{"status":"ok","worker":"ok"}`.

## Release

The web app reads fields the API must already send, so **the API and worker go
first**.

```bash
dc exec api node dist/db/backup-cli.js "/app/data/before-$(date -u +%Y%m%dT%H%M%SZ).db"
docker tag muxledger-api:latest muxledger-api:previous
# update the source, then:
dc build
dc stop
dc run --rm api node dist/db/migrate-cli.js
dc up -d --wait
```

Payments made while the worker is stopped are not lost. It continues from the last
ledger it read. A server started on a database that still needs a migration exits
and logs `server.database_not_migrated` or `worker.database_not_migrated`.

Then deploy the web app and check `/api/health`.

## Roll back

Web first, then the API:

```bash
docker tag muxledger-api:previous muxledger-api:latest
dc up -d --wait
```

Migration `0008` only adds columns that may be empty, and the version before it
runs on the migrated database, so the data can stay. If a later release says that
its migration cannot be undone this way, restore the backup from before the
release. The worker then reads the missing payments from the chain again, but
**customers, invoices and addresses made since the backup are lost**. A payment to
a lost address is kept and shown as having no owner.

## Back up and restore

```bash
dc exec api node dist/db/backup-cli.js "/app/data/backup-$(date -u +%Y%m%dT%H%M%SZ).db"
```

This makes a consistent copy while everything runs, opens it, and checks its
integrity. It exits with 1 if any of that fails. Outside Docker, use
`pnpm db:backup <file>` with an absolute path.

Nothing schedules backups for you. A line for the crontab of root, who may
delete the container's files, that keeps two weeks (adjust the path):

```text
15 3 * * * cd /srv/muxledger && docker compose -f docker-compose.deploy.yml exec -T api node dist/db/backup-cli.js "/app/data/backup-$(date -u +\%Y\%m\%d).db" && find data -name 'backup-*.db' -mtime +14 -delete
```

Copy the files to another machine as well. The chain can give back payments, but
not which customer or invoice an address belongs to.

To restore:

```bash
dc stop
sudo mkdir -p data/broken && sudo mv data/muxledger.db* data/broken/
sudo cp data/backup-20261225.db data/muxledger.db
sudo chown 1000:1000 data/muxledger.db
dc run --rm api node dist/db/migrate-cli.js
dc up -d --wait
```

Move the `-wal` and `-shm` files away together with the database, as above. Left
next to a restored file, they can damage it. Restore within about seven days, or
the worker stops with a [retention gap](#ingestion_retention_gap).

CI runs a backup and a restore with the real image on every pull request
([`.github/smoke.sh`](../.github/smoke.sh)).

## Monitoring

| Address                      | Access | Answers                                                          |
| ---------------------------- | ------ | ---------------------------------------------------------------- |
| `GET /api/health` on the web | Public | 200 if the site, API and worker work. Point an uptime check here |
| `GET /health` on the API     | Public | 200 while the process runs                                       |
| `GET /ready` on the API      | Public | 200 while the database answers                                   |
| `GET /health/worker`         | Public | 503 if any asset was not read for two minutes                    |
| `GET /v1/metrics` on the API | Token  | Metrics for Prometheus                                           |

[`uptime.yml`](../.github/workflows/uptime.yml) asks the public site every 15
minutes, and GitHub mails the owner when it fails. For your own deployment, change
the address and the repository name in it. It can start late, and GitHub stops it
after 60 days without activity in the repository, so use a real monitor if minutes
matter.

Docker checks the API and worker too, and shows the result in `docker ps`. It
restarts a process that exits, not one that is unhealthy.

Alerts worth having. The books have one series for each asset, labelled `asset` with
its contract ID, so these rules cover all of them:

| Alert                                                          | Means                                 |
| -------------------------------------------------------------- | ------------------------------------- |
| `/api/health` fails for 5 minutes                              | Visitors or payments are affected     |
| `muxledger_worker_healthy == 0`                                | Payments are not being read           |
| `muxledger_books_status{status="mismatch"} == 1`               | Recorded and actual balance differ    |
| `muxledger_webhook_deliveries{status="failed"} > 0`            | Your system missed an event           |
| The webhook `treasury.changed` that you did not cause yourself | Someone else may control the treasury |

Logs are one JSON object per line on standard output, from all three programs.
`requestId` in an error answer, `x-request-id` in its headers, `reqId` in the API
log and `apiRequestId` in the web log are the same value. Tokens and checkout
links are not logged; requests appear with their route, such as `/v1/checkout/:id`.

```bash
dc logs --since 1h worker | grep '"level":[56]0'
```

## When something is wrong

Start with `dc ps`, then `GET /v1/status`. `lastErrorCode` there, or on the
System page of the console, says why the worker is not moving. Each asset is read on
its own, so one can stop while the others go on: look at every entry of `streams`.
The worker never skips a ledger it cannot read, so it stays where it is until the cause is gone.

| `lastErrorCode`                           | Cause and what to do                                                                                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `STELLAR_RPC_ERROR`                       | The RPC is down or slow. The worker keeps trying. If it lasts, set another `STELLAR_RPC_URL` and run `dc up -d`                                   |
| `INGESTION_RETENTION_GAP`                 | See [below](#ingestion_retention_gap)                                                                                                             |
| `INGESTION_START_LEDGER_OUT_OF_RETENTION` | `INGESTION_START_LEDGER` is older than what the RPC keeps. Use an RPC with a longer history once                                                  |
| `INGESTION_CURSOR_AHEAD`                  | The RPC is behind what was already read, or testnet was [reset](#testnet-was-reset)                                                               |
| `INGESTION_TRANSACTION_UNVERIFIED`        | The RPC cannot show the transaction of an event yet. If it lasts, set another RPC                                                                 |
| `INGESTION_TRANSACTION_MISMATCH`          | Event and transaction disagree. Do not work around it. Compare with another RPC and an explorer                                                   |
| `INVALID_SAC_EVENT`                       | A transfer or treasury event does not have the expected shape. Look it up on an explorer and open an issue. Stellar or the asset may have changed |
| `INGESTION_INVALID_CURSOR`                | The stored position is damaged. Restore the latest backup                                                                                         |
| `INGESTION_NO_PROGRESS`, `…_UNEXPECTED_…` | The RPC sent something it should not. Set another RPC. If it stays, open an issue with the log line                                               |

### `INGESTION_RETENTION_GAP`

The worker was off for longer than the RPC keeps events, about seven days on the
public one. Payments may lie in the gap, so it refuses to jump over it.

1. Find an RPC provider for testnet that keeps a longer history. Stellar's
   documentation has a list of providers.
2. Set `STELLAR_RPC_URL` to it and run `dc up -d`. The worker catches up from
   where it stopped, 1,000 ledgers at a time.
3. When the Books page says the books match the chain, switch back if you like.

Do not edit the cursor in the database. The books would be wrong for good.

### The books do not match

Status `mismatch` means the worker has read everything and the totals still
differ.

1. Look at `differenceMinor` in `GET /v1/books`. For an asset other than the main
   one, add `?assetContractId=`. Above zero, the treasury holds
   more than the records explain. Below zero, less.
2. Compare the movements and payments with the contract's page on an explorer.
3. Usual causes: `INGESTION_START_LEDGER` was after the first payment, or, on a
   version before this was recorded, the asset's issuer paid the contract, was
   paid by it, or clawed funds back.
4. Do not refund or change records to make the number fit.

### Webhooks fail

Failed deliveries are on the Books page, or in
`GET /v1/webhooks/deliveries?status=failed`. `lastResponse` says what your
receiver answered. Fix the receiver, then press **Send again**, or call
`POST /v1/webhooks/deliveries/{id}/retry`. The event keeps its ID, so a receiver
that already handled it can ignore it.

### Testnet was reset

Stellar resets testnet from time to time. Contracts, accounts and balances are
gone, and ledgers count from the start. The old records describe a chain that no
longer exists, so begin again: move `data/` away, deploy a new contract, set its ID
and `INGESTION_START_LEDGER`, and follow
[First deployment](#first-deployment).

## Add an asset

One treasury can take several assets. The first, `STELLAR_ASSET_CONTRACT_ID`, is
the one an invoice is in when nobody says otherwise. Nothing has to be migrated.

1. Add a trustline for the new asset to the payout account. Without one, settling
   is refused and the money waits in the treasury. XLM needs none.
2. On the API and worker, add its contract ID to `STELLAR_MORE_ASSET_CONTRACT_IDS`
   and set `INGESTION_START_LEDGER` to a recent ledger. The new asset is read from
   there. Every asset that was read before goes on where it stopped.
3. Run `dc up -d --wait`, and wait until `GET /v1/status` lists the asset under
   `streams` with a `cursor` whose `lastStatus` is not `failed`.
4. On the web app, add `CODE:DECIMALS:CONTRACT_ID` to `MORE_ASSETS` and redeploy.
   **List every contract from step 2 there.** The web app shows an asset it does
   not know under the name of the main one.

Do not remove an asset that has been billed in. The worker would stop reading its
payments, and its records would no longer show in any total.

## Take payments from Base

Works for Circle's testnet USDC, once [the deployment bills in it](#add-an-asset).
Only the web app needs a setting.

1. Deploy the receiver for your treasury, as described in
   [`contracts/README.md`](../contracts/README.md#receiver-for-payments-from-other-chains).
   It serves that one treasury for good.
2. Set `CCTP_RECEIVER_ID` on the web app to its contract ID and redeploy. USDC
   invoices now offer "Pay from Base". The page refuses to pay if the receiver belongs
   to another treasury.

To stop, clear the setting. A payment that is on its way can still be delivered with
the Stellar CLI, by calling `receive` on the receiver.

**A payer says they paid on Base and the invoice is still open.** The USDC is burned
and waits for its delivery. Ask for the transaction on Base, open
`<web app>/pay/<invoice id>?base=<transaction hash>` and press "Finish this payment".
Anyone may do that, and it cannot pay twice. The page refuses a transaction that was
meant for another invoice. Circle's fast signature is good for about a day; after that
the page asks Circle for a new one.

**Refunds** go to an address on Stellar. Ask the payer for one that accepts USDC.

**USDC was sent to the receiver directly.** Call `sweep` with the asset's contract ID.
It passes the balance on to the treasury, where it shows as money without a number.

## Use another contract or main asset

Start with an empty database, as after a testnet reset. Addresses belong to the
contract they were issued for, and invoices to their asset. With the old database,
the worker no longer sees payments to old addresses, and a payment in the new
asset to an old invoice is kept without an owner.

## Change a secret

| Secret                           | How                                                                                                                                      |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `API_ACCESS_TOKEN`               | Change it in `.env`, run `dc up -d`, then change it in the web app and redeploy. The console and checkout show errors until both match   |
| `DASHBOARD_PASSWORD`             | Change it in the web app and redeploy. Sessions that are open stay valid for up to 12 hours; change `SESSION_SECRET` too to end them now |
| `SESSION_SECRET`                 | Change it in the web app and redeploy. Everyone has to sign in again                                                                     |
| `WEBHOOK_SECRET`                 | Change it in `.env`, run `dc up -d`, and change it in your receiver. Deliveries your receiver rejects in between are tried again         |
| Treasury admin or payout account | See the next section                                                                                                                     |

## Manage the contract

The server cannot do any of this, because it holds no key. Use the
[Stellar CLI](https://developers.stellar.org/docs/tools/cli) with the admin's key.
Refunds are made in the console with a wallet.

```bash
alias treasury='stellar contract invoke --network testnet --id <CONTRACT_ID> --source <admin-key-name> --'

treasury admin
treasury settlement_address
treasury reserve --asset <ASSET_CONTRACT_ID>

# Keep 5 XLM back for refunds. The amount is in base units.
treasury set_reserve --asset <ASSET_CONTRACT_ID> --amount 50000000

# Send settlements somewhere else. This works at once and cannot be delayed.
treasury set_settlement_address --settlement_address <G...>

# Hand over in two steps. Nothing changes until the new admin accepts.
treasury propose_admin --new_admin <G...>
stellar contract invoke --network testnet --id <CONTRACT_ID> --source <new-admin-key-name> -- accept_admin
```

The Books page shows the new values after the worker's next read, and a
`treasury.changed` webhook is sent.

If the admin key is lost, nobody can refund or change the payout address any more.
Settling still works. If it may be stolen, hand over to a new key at once, then
check the payout address.
