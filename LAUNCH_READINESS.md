# Launch readiness

The single record of what was audited, what changed, what is proven, and what is still open.
Nothing is marked done without a check that can be repeated.

- **Scope:** testnet product, ready to be judged, self-hosted and extended.
- **Audit baseline:** `main` at `5f22523`, 25 December 2026.
- **Status:** in progress.

## Baseline

What the audit ran before anything changed.

| Check                                | Result                                                           |
| ------------------------------------ | ---------------------------------------------------------------- |
| `pnpm verify`                        | Passed, with a warning that `metadataBase` is not set            |
| `pnpm contracts:check`               | Passed, 11 tests; the rebuilt WASM hash equals the committed one |
| `pnpm test:e2e`                      | Passed, 17 tests, against the development server                 |
| `gitleaks` on the full history       | No leaks                                                         |
| `pnpm audit`                         | 4 advisories: 1 high, 3 moderate                                 |
| `/robots.txt`, `/sitemap.xml` (live) | 404                                                              |

## Backlog

P1 blocks a serious launch, P2 is expected of one, P3 is polish.

| #   | P   | Gap found                                                                                           | Done when                                                            | Status |
| --- | --- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------ |
| 1   | P1  | Known advisories in shipped dependencies                                                            | `pnpm audit` is clean                                                | Done   |
| 2   | P1  | Nobody can see who controls the treasury, where it pays out, or its reserve                         | Books shows all three from the chain; a change is announced          | API    |
| 3   | P1  | An invoice cannot be paid until a second step issues its address; a failure between them orphans it | One request creates both or neither                                  | Open   |
| 4   | P1  | A webhook that failed for good cannot be sent again or even found once 20 newer ones exist          | Failed deliveries can be listed and sent again, by API and console   | Open   |
| 5   | P1  | API and worker start on an unmigrated database, then fail on every request                          | Both refuse to start and name the command to run                     | Open   |
| 6   | P1  | A dead or stuck worker is invisible from outside                                                    | A probe answers 503; compose reports it; metrics are scrapable       | Open   |
| 7   | P1  | No script policy in the CSP                                                                         | Nonce-based `script-src`, tested on a production build               | Open   |
| 8   | P1  | The login throttle trusts the first `X-Forwarded-For` entry, which a client can choose              | A forged header does not get a fresh allowance                       | Open   |
| 9   | P1  | No procedure for restore, rollback, a retention gap, or a testnet reset                             | Each is written down and its commands have been run                  | Open   |
| 10  | P2  | Records cannot leave the product                                                                    | Payments and invoices export as CSV with the filters on screen       | Open   |
| 11  | P2  | Public checkout polling has no rate limit; API requests have no timeout                             | Both limited and tested                                              | Open   |
| 12  | P2  | Web server swallows API errors                                                                      | Failures are logged as JSON with the API request ID                  | Open   |
| 13  | P2  | Backups are never checked                                                                           | Backup runs an integrity check; restore is tested                    | Open   |
| 14  | P2  | No API reference                                                                                    | OpenAPI file that a test compares with the real routes and responses | Open   |
| 15  | P2  | No robots, sitemap, manifest or canonical host off Vercel                                           | All served and tested                                                | Open   |
| 16  | P2  | E2E runs against the development server, in one browser                                             | Runs against the production build, in Chromium, Firefox and WebKit   | Open   |
| 17  | P2  | CI does not build the images, audit dependencies, or compare the contract hash                      | All three run on every pull request                                  | Open   |
| 18  | P3  | No changelog, contribution guide or pull request template                                           | Added and accurate                                                   | Open   |
