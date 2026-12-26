# Launch readiness

The single record of what was audited, what changed, what is proven, and what is still open.
Nothing is marked done without a check that can be repeated.

- **Scope:** testnet product, ready to be judged, self-hosted and extended.
- **Audit baseline:** `main` at `5f22523`, 25 December 2026.
- **Status:** released on testnet on 25 December 2026, `main` at `8a2c1c1`. Not ready for
  real money, and not meant to be; see [Open](#open).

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
