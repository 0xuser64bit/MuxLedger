# Launch readiness

The single record of what was audited, what changed, what is proven, and what is still open.
Nothing is marked done without a check that can be repeated.

- **Scope:** testnet product, ready to be judged, self-hosted and extended.
- **Audit baseline:** `main` at `5f22523`, 25 December 2026.
- **Status:** released on testnet on 25 December 2026, `main` at `8a2c1c1`. Not ready for
  real money, and not meant to be; see [Open](#open). The second pass below was
  released on 27 December 2026, `main` at `996cc61`, on the site and on the server.
  The third pass was released on 29 December 2026, `main` at `35f806d`, on both.

## Third pass

29 December 2026, on the branch `multi-asset-usdc`, from `main` at `8cda63f`. Two
additions: one deployment that bills in XLM and USDC, and paying a USDC invoice from Base.

### Shown on testnet

| What                                                            | Proof                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| USDC burned on Base pays an invoice's `W...` address on Stellar | [Burn](https://sepolia.basescan.org/tx/0xa87a8b73f2af8da81991a1b27c934128a72da662721649fa087e7c2288827ab4), [payment](https://stellar.expert/explorer/testnet/tx/2de64ebb1c58aad1a68f53eb923038f31e0a0eddd48c6f128f83ac446f4de309), 8.5 s apart. `pnpm demo:check --base` repeats it |
| The same from the checkout page, with the free test account     | 25 USDC in 49 s from the button to "paid in full", without a wallet or faucet                                                                                                                                                                                                        |
| Closing the page after the burn                                 | Reloaded, then finished in 6.7 s                                                                                                                                                                                                                                                     |
| Finishing it from a link after the invoice was paid another way | Arrived. The invoice shows as overpaid, so it can be refunded                                                                                                                                                                                                                        |

### Found and fixed in review

| Finding                                                                                | Proof                                                               |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| When finishing a payment from a link failed once, the page offered to pay again        | E2E "a payment on its way is not made twice"                        |
| An invoice that was paid meanwhile hid the button that finishes a payment from Base    | Done by hand on testnet, in the production build                    |
| If the bundler went silent after taking a payment, the page said that nothing was sent | Read in the code. Not reproduced                                    |
| The refund form suggested the receiver contract, which is not the payer                | Seen in the console. The form is now empty and refuses that address |

### Gates at the end of this pass

Run on 29 December 2026 on macOS.

| Check                                            | Result                                                                             |
| ------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Format, lint, types, unit tests, build           | Passed, 564 unit and integration tests                                             |
| E2E on the production build                      | Passed, 65 tests in Chromium and WebKit. Firefox does not start here; CI runs it   |
| `pnpm demo:check --stablecoin --base` on testnet | Passed, 12 of 12                                                                   |
| `pnpm contracts:check`                           | Passed, 19 tests; both WASM files equal the committed ones                         |
| `pnpm audit --prod`                              | No known vulnerabilities                                                           |
| The server image                                 | Its install and build steps ran in an empty folder. The image itself was not built |

### Released

29 December 2026, on the live VM and site.

| Step                                      | Result                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rehearsal on a copy of the live database  | Customers, invoices, addresses and payments the same as before, balanced                                                                                                                                                                                                                                                                                                                                                    |
| Backup, update and start on the VM        | API down for 7 seconds, no warnings in the logs                                                                                                                                                                                                                                                                                                                                                                             |
| Receiver for the live treasury            | [`CDCYDH2I…CG3L`](https://stellar.expert/explorer/testnet/contract/CDCYDH2IRMWMVTRIDNNWK7O6A2KS4OV2OQ6OZGS2VO3FV7QAIUSJCG3L), its code equals the committed build                                                                                                                                                                                                                                                           |
| Merge                                     | After all five CI checks passed, with Firefox. The browser job hung while downloading browsers and was run again                                                                                                                                                                                                                                                                                                            |
| Payments on the live site                 | [XLM](https://stellar.expert/explorer/testnet/tx/ff822a671f4fff525bc555e2db3c9f4de6074de380bbc2ee6df3d48b846f67c7) in 8.6 s, [USDC](https://stellar.expert/explorer/testnet/tx/424349cab18b00ff6161e80f67519b826b7711b3b313bd00e1c92872efe04198), and [USDC from Base](https://stellar.expert/explorer/testnet/tx/e3aa559b0d21b807c174e100c4b5493062b84c6a3c388c99421f48f046308e4c) in 47 s. Both books balanced afterwards |
| USDC trustline on the live payout account | [Added](https://stellar.expert/explorer/testnet/tx/d94f07d6ad90afa16abd962653bfd8d1b3885e65670b5daa91e7b8b6b3ba11ef)                                                                                                                                                                                                                                                                                                        |
| USDC settlement on the live site          | [50 USDC](https://stellar.expert/explorer/testnet/tx/9931005ef76833d08e0316f592b0b5467882d8669a2816c7ec98d40a942d7d1a) sent to the payout account by a free test account, and the books balanced afterwards                                                                                                                                                                                                                 |

### Not shown

- Paying from Base with a real browser wallet. It was tested with a stand-in.
- Circle signing a burn again after its first signature ran out, about a day later.
- An independent look at the receiver contract.

## Second pass

Started on 27 December 2026 from `main` at `cfe4e85`, on the branch `launch-pass-2`. The
sections after this one are the record of the first pass.

### Profile

| Question    | Answer                                                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Product     | Gives every invoice its own Stellar address inside one treasury contract, and matches payments to it. For people who bill in Stellar assets            |
| Surfaces    | Public landing and checkout pages, operator console, HTTP API, chain-reading worker, outgoing webhooks, SQLite, a Soroban contract                     |
| Not present | AI features, Solana code, user accounts, server-side keys                                                                                              |
| Stack       | TypeScript, Next.js, Fastify, Drizzle on SQLite, Rust. [Architecture](docs/architecture.md) was compared with the code and is current                  |
| Delivery    | Five required CI checks, Vercel for the web, a VM with Docker Compose for API and worker                                                               |
| Maturity    | Released on testnet                                                                                                                                    |
| Top risks   | Money attributed or counted wrongly, a list that outgrows a request, an operator refunding to the wrong place, one admin key, backups on the same disk |

### Commands

| Command                      | Decision | Reason                                                                       |
| ---------------------------- | -------- | ---------------------------------------------------------------------------- |
| `/map`                       | Ran      | `docs/architecture.md` already is the map, so no second file is added        |
| `/spec`                      | Skipped  | Nothing is half built                                                        |
| `/solana-audit`              | Run      | No Solana code. Its method is applied to the Soroban contract                |
| `/qa`                        | Run      | Always                                                                       |
| `/backend-audit`             | Run      | API, worker, webhooks                                                        |
| `/db-audit`                  | Run      | SQLite holds the ledger                                                      |
| `/frontend-audit`            | Run      | Console and public pages                                                     |
| `/ai-audit`                  | Skipped  | No model is called anywhere                                                  |
| `/refactor`                  | Run      | Only what the audits point at                                                |
| `/test-gap`                  | Run      | After the audits                                                             |
| `/deps`, `/ci`               | Run      | Always                                                                       |
| `/tech-debt`                 | Run      | Survey, then the safe items                                                  |
| `/ux-flows`, `/a11y`, `/seo` | Run      | Paying, billing and refunding happen in a UI, and the landing page is public |
| `/copy`                      | Run      | With the flows, for texts that mislead                                       |
| `/logo-loader`, `/redesign`  | Skipped  | The browser review found no broken design language                           |
| `/incident`                  | Skipped  | No live symptoms                                                             |
| `/docs-refresh`              | Run      | Last, when the code is stable                                                |
| `/ship`                      | Run      | The final gate                                                               |

### Order and acceptance

| Phase                        | Accepted when                                                                       | Status |
| ---------------------------- | ----------------------------------------------------------------------------------- | ------ |
| 1. Baseline                  | Every gate has run on the untouched code                                            | Done   |
| 2. QA and audits             | Each suspicion is reproduced or dropped, with the command or test that decided it   | Done   |
| 3. Fixes                     | Each defect has a test that failed before its fix, and a commit of its own          | Done   |
| 4. Test gaps, deps, CI, debt | Critical paths that no test would notice breaking are covered; safe updates are in  | Done   |
| 5. Flows, a11y, SEO, copy    | Every critical journey was walked in a real browser, on a phone and a desktop width | Done   |
| 6. Docs                      | Claims and commands touched by this pass were executed again                        | Done   |
| 7. Second look and ship gate | All gates pass on the final commit                                                  | Done   |

### Baseline of this pass

| Check                                        | Result                                            |
| -------------------------------------------- | ------------------------------------------------- |
| `pnpm verify`                                | Passed, 500 unit and integration tests            |
| E2E on the production build                  | Passed, 57 tests in Chromium and WebKit           |
| `pnpm contracts:check`                       | Passed                                            |
| `pnpm audit`, `gitleaks` on the full history | No known vulnerabilities, no leaks in 156 commits |

### Found and fixed

Each was reproduced first, and has a test that failed before its fix.

| P   | Finding                                                                                                                 | Proof                                                                                                                                                                                                                                                                                                              |
| --- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1  | A payment from the asset's own issuer was never seen. The invoice stayed unpaid and the books stopped matching for good | Testnet: [mint](https://stellar.expert/explorer/testnet/tx/cd8b0ff6d68999c84cf0c5e3578fdfb1679e7b48d791fe720b4cbc38920203c5), [burn](https://stellar.expert/explorer/testnet/tx/f51515c04acba45689fd129430588cc7b67023edd57ce6d12112e7ad019b2f51). The daily `pnpm demo:check --stablecoin` now has the issuer pay |
| P1  | A refund to one of the treasury's own addresses moved nothing and used up the only refund a payment has                 | Testnet: [accepted by the contract](https://stellar.expert/explorer/testnet/tx/078e78b6c89a051db7870ac03a92a6a00ec7308e4b9c1ca05ed066229e2e2f10). Now refused before signing, `client.test.ts`                                                                                                                     |
| P2  | Money clawed back by the issuer was a mismatch without an explanation                                                   | Testnet: [clawback](https://stellar.expert/explorer/testnet/tx/701aeae8cae22cd252e6b46b68d7a2da1b74741fa843e710a56afca44abd1185). The worker read it and the books balanced. `books.test.ts`                                                                                                                       |
| P2  | Refunding from an account that is not the admin failed on Stellar, for a fee, and the message did not say why           | Testnet: [the failure](https://stellar.expert/explorer/testnet/tx/1c93f757eb88eb54b0d464283d728943a6b98df0fa85dd3af9469ed9fca3247c). `client.test.ts`, `pnpm demo:check`                                                                                                                                           |
| P2  | A deployment pointed at another asset with its old database counted the new units toward old invoices                   | `books.test.ts`                                                                                                                                                                                                                                                                                                    |
| P2  | Customers, invoices and addresses could only be read whole, 16 MB for 50,000 invoices                                   | `operator-api.test.ts`                                                                                                                                                                                                                                                                                             |
| P3  | Balances and the payment list matched refunds to payments by different rules                                            | `books.test.ts`                                                                                                                                                                                                                                                                                                    |
| P3  | A webhook the receiver accepted was sent again if the connection broke after its answer                                 | `webhooks.test.ts`                                                                                                                                                                                                                                                                                                 |
| P3  | An amount like 1,000 was answered with a note about decimal places                                                      | `action-validation.test.ts`, seen in Chromium                                                                                                                                                                                                                                                                      |

Looked at and left alone:

- **Scale.** With 10,000 customers, 50,000 invoices and 100,000 payments in memory, every
  console and checkout request took under 0.3 s.
- **Dependencies.** No advisories. `typescript-eslint` 8.77 was two days old and only
  lints. TypeScript 7 is not supported by it yet. The font packages have a new major
  version and no fix we need.
- **CI.** Actions are pinned, permissions are read-only, the contract is compared byte by
  byte.
- **Contract.** Unchanged, because its hash is published. The refund to itself is stopped
  in the client; someone using the Stellar CLI with the admin key can still make it.

### Gates at the end of this pass

Run on 27 December 2026 on macOS, on the code of `launch-pass-2`.

| Check                                        | Result                                                                           |
| -------------------------------------------- | -------------------------------------------------------------------------------- |
| `pnpm verify`                                | Passed, 516 unit and integration tests                                           |
| E2E on the production build                  | Passed, 57 tests in Chromium and WebKit. Firefox does not start here; CI runs it |
| `pnpm demo:check` on testnet                 | Passed, 7 of 7                                                                   |
| `pnpm demo:check --stablecoin` on testnet    | Passed, 9 of 9, in an issued dollar                                              |
| `pnpm contracts:check`                       | Passed, 11 tests; the WASM equals the committed one                              |
| `.github/smoke.sh` in a fresh clone          | Passed: build, refuse without tables, migrate, start, back up, restore           |
| `pnpm audit`, `gitleaks` on the full history | No known vulnerabilities, no leaks                                               |

### Debt

- `webhook_deliveries` is never cleaned up. It grows by one or two rows per payment.
- `/v1/invoices` works out every balance even when it returns one page.

## Baseline

What the audit ran before anything changed.

| Check                                                       | Result                                                                                                                                                                                                                                                                                              |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm verify`                                               | Passed, with a warning that `metadataBase` is not set                                                                                                                                                                                                                                               |
| `pnpm demo:check --stablecoin` on testnet, 26 December 2026 | Passed, 8 of 8, in an issued dollar and in Circle's testnet USDC. A USDC invoice was also paid, refunded and settled in Chromium, with a stand-in for the wallet extension ([payment](https://stellar.expert/explorer/testnet/tx/d5b5d82bf6aaa6489b5b990559e29203a7db3b88f5166195b44581002480c16f)) |
| `pnpm contracts:check`                                      | Passed, 11 tests; the rebuilt WASM hash equals the committed one                                                                                                                                                                                                                                    |
| `pnpm test:e2e`                                             | Passed, 17 tests, against the development server                                                                                                                                                                                                                                                    |
| `gitleaks` on the full history                              | No leaks                                                                                                                                                                                                                                                                                            |
| `pnpm audit`                                                | 4 advisories: 1 high, 3 moderate                                                                                                                                                                                                                                                                    |
| `/robots.txt`, `/sitemap.xml` (live)                        | 404                                                                                                                                                                                                                                                                                                 |

## Backlog

P1 blocks a serious launch, P2 is expected of one, P3 is polish. The last column
names the check that proves the item, so it can be repeated.

| #   | P   | Gap found                                                                      | Status | Proof                                                                                         |
| --- | --- | ------------------------------------------------------------------------------ | ------ | --------------------------------------------------------------------------------------------- |
| 1   | P1  | Known advisories in shipped dependencies                                       | Done   | `pnpm audit` finds none; CI fails on new ones                                                 |
| 2   | P1  | Nobody could see who controls the treasury, where it pays out, or its reserve  | Done   | `books.test.ts`, E2E "shows where the treasury pays out", read from the live testnet contract |
| 3   | P1  | An invoice could not be paid until a second step issued its address            | Done   | `issuance-api.test.ts`, E2E "an invoice that can be paid at once"                             |
| 4   | P1  | A webhook that failed for good could not be found or sent again                | Done   | `monitoring.test.ts`, E2E "a webhook that gave up can be sent again"                          |
| 5   | P1  | API and worker started on an unmigrated database, then failed on every request | Done   | `.github/smoke.sh` expects the refusal                                                        |
| 6   | P1  | A dead or stuck worker was invisible from outside                              | Done   | `monitoring.test.ts`, `public-surface.test.ts`                                                |
| 7   | P1  | No script policy in the CSP                                                    | Done   | E2E "pages run their own scripts and no others", in the production build                      |
| 8   | P1  | The sign-in throttle trusted an address the client can choose                  | Done   | `rate-limit.test.ts`                                                                          |
| 9   | P1  | No procedure for restore, rollback, a retention gap, or a testnet reset        | Done   | [Operations](docs/operations.md); see [Rehearsed](#rehearsed) for which were run              |
| 10  | P2  | Records could not leave the product                                            | Done   | `csv.test.ts`, E2E "exports what the filters show"                                            |
| 11  | P2  | No limit on checkout polling, no timeout on API requests                       | Done   | `public-surface.test.ts`; the 30 s timeout is a Fastify setting                               |
| 12  | P2  | The web server swallowed API errors                                            | Done   | `public-surface.test.ts`                                                                      |
| 13  | P2  | Backups were never checked                                                     | Done   | `backup-cli.test.ts` damages a database; `.github/smoke.sh` restores one                      |
| 14  | P2  | No API reference                                                               | Done   | `openapi.test.ts` compares it with real routes and responses                                  |
| 15  | P2  | No robots, sitemap, manifest or canonical address off Vercel                   | Done   | `public-surface.test.ts`, E2E "crawlers find the landing page"                                |
| 16  | P2  | E2E ran against the development server, in one browser                         | Done   | See [Verification](#verification)                                                             |
| 17  | P2  | CI did not build the image, audit dependencies, or compare the contract        | Done   | `.github/workflows/ci.yml`                                                                    |
| 18  | P3  | No changelog, contribution guide or pull request template                      | Done   | The files                                                                                     |

## Found by review

Two independent reviews read the finished branch, one as an attacker of the code, one
as a judge, an operator and a developer. Each finding below was reproduced, fixed, and
given a test where one is possible.

| Finding                                                                                  | Fix                                                  |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `pnpm db:backup <file>` wrote to a file called `--` and reported success, also on `main` | The test now goes through the root script            |
| Two RPC nodes a ledger apart caused false `treasury.changed` alarms                      | Older answers are ignored; the test fails without it |
| The API log contained checkout IDs and search text                                       | Requests are logged by route                         |
| Following the README deployed a server that billed into our treasury and read nothing    | README and `.env.example` name what must be set      |
| The landing page said nobody can change where settlements go. The admin can              | Corrected                                            |
| A refunded payer saw 60 received for a paid invoice of 48.50, without the refund         | Shown on the checkout                                |
| A backup of an empty database passed, and left two extra files behind                    | Refused; one file                                    |
| Without `SITE_URL`, the canonical address was `localhost`                                | No canonical address, and a warning in the log       |
| `/api/health` ignored a path in `API_BASE_URL`                                           | Kept                                                 |
| The API reference missed two filters and had a wrong value                               | Corrected; the test looks for undocumented filters   |

Not changed: Next.js's built-in page for a crash of the root layout is prerendered, so its
script does not run under the policy. The text shows, the reload button may not work.

## Verification

Run on 25 December 2026 on macOS, on the code of this branch.

| Check                                        | Result                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm verify`                                | Passed, 478 unit and integration tests                                                                                                                                                                                                                                                                                    |
| E2E on the production build                  | Passed, 53 tests: everything in Chromium, the public pages in WebKit                                                                                                                                                                                                                                                      |
| E2E in Chromium, Firefox and WebKit on Linux | Passed in CI, 92 tests. Firefox does not start on the machine used for the checks above                                                                                                                                                                                                                                   |
| Real payment in the browser on testnet       | Paid and matched in Chromium ([transaction](https://stellar.expert/explorer/testnet/tx/429cce77e69f3f1bfa6244127bd1510d8a390885b02e8155eb2ae12ff3bd8b60)) and WebKit ([transaction](https://stellar.expert/explorer/testnet/tx/59f37fa06fff2fca10169dcf4573135c8fa35b126cbb14a9c9c9692ea0a558b8)), without console errors |
| `pnpm demo:check` on testnet                 | Passed, 7 of 7. Two of the earlier runs that day failed, one because the public faucet turned a request down, the other without a recorded cause. The faucet is now asked up to three times                                                                                                                               |
| `pnpm contracts:check`                       | Passed, 11 tests. The build equals the published contract                                                                                                                                                                                                                                                                 |
| `.github/smoke.sh`                           | Passed: image, refusal to start, migration, backup, restore                                                                                                                                                                                                                                                               |
| `pnpm audit`                                 | No known vulnerabilities                                                                                                                                                                                                                                                                                                  |
| `gitleaks` on the full history               | No leaks                                                                                                                                                                                                                                                                                                                  |
| Production licences                          | MIT, Apache-2.0, BSD-3-Clause, ISC, OFL-1.1 (fonts), CC-BY-4.0 (browser data), LGPL-3.0 (libvips, a separate library used by Next.js)                                                                                                                                                                                     |
| Accessibility (axe) and sideways scrolling   | None found on 16 pages at 320 and 1440 px                                                                                                                                                                                                                                                                                 |

### Rehearsed

| Procedure                                 | How                                                                          |
| ----------------------------------------- | ---------------------------------------------------------------------------- |
| Upgrade from `main` with migration `0008` | Seeded with `main`, migrated, read with this branch: same payments, balanced |
| Rollback without restoring                | `main` on the migrated database: same payments, balanced                     |
| Backup and restore                        | `.github/smoke.sh`, with the real image and compose file                     |
| Admin commands                            | Names and arguments checked against the live contract. None was sent         |
| Retention gap                             | The refusal is tested. Catching up through another RPC was not tried         |
| Testnet reset                             | Not tried                                                                    |

## Released

25 December 2026, on the live VM and site.

| Step                                                                        | Result                                                                                                                                                                                                                                                                               |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Migration `0008` on a copy of the live database                             | Customers, invoices, addresses and payments the same as before, balanced                                                                                                                                                                                                             |
| Backup, migration and start on the VM                                       | API down for about 13 seconds, no warnings in the logs                                                                                                                                                                                                                               |
| Merge                                                                       | After all CI checks passed on the merged commit                                                                                                                                                                                                                                      |
| Payments on the live site                                                   | Paid in [Chromium](https://stellar.expert/explorer/testnet/tx/c65bd9b5ac53cccd97835359cd1d0100d32799c03e84f8a8d980eac3b84206dc) and [WebKit](https://stellar.expert/explorer/testnet/tx/87c30baff8b4504964381353382ed5fb7f7bd191384834f9a56e5e1c8cb6f838), books balanced afterwards |
| Daily backup on the VM, 03:15 its time, kept 14 days                        | Cron ran it once. A server started from that copy gave the same records and balanced books                                                                                                                                                                                           |
| `main` protected on GitHub                                                  | The five CI checks are required, from administrators too. Force pushes and deletion are off                                                                                                                                                                                          |
| Uptime check every 15 minutes, [`uptime.yml`](.github/workflows/uptime.yml) | Its command was run against the live site and against an address that fails. It starts running once it is on `main`                                                                                                                                                                  |

## Open

### Needs the owner

| What                                         | Why                                                                                                      |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Copy the backups off the VM                  | They are on the same disk as the database, so losing the VM loses both                                   |
| An uptime monitor that is faster than GitHub | The scheduled check can start late, and GitHub stops it after 60 days without activity in the repository |

### Before real money

| What                                                               | Why                                                          |
| ------------------------------------------------------------------ | ------------------------------------------------------------ |
| An audit of the contract                                           | Nobody independent has read it                               |
| A multi-signature admin and a delay on changing the payout address | One key can redirect every settlement at once                |
| A test with the real wallet extension                              | It was tested with a stand-in that speaks its message format |
| User accounts and roles                                            | There is one operator password                               |
