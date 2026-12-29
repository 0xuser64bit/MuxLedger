# Security Policy

MuxLedger's servers hold no Stellar keys and submit no transactions. Payments,
settlements and refunds are signed in the browser. The rules below are
requirements for every change.

## Reporting a vulnerability

Please do not open a public issue for a suspected vulnerability, and never
include private keys, seed phrases, credentials, tokens, `.env` values, or
customer data in a report.

Use GitHub's private vulnerability reporting for this repository if enabled, or
contact the maintainer through a private channel they have published. Include a
minimal reproduction, affected paths, and impact. Allow time for triage before
public disclosure.

## Security-critical invariants

These rules apply to all code, documentation, tests, contracts, and CI:

1. **No floating-point money.** Financial amounts use exact integer/decimal
   representations only. Never store, transport, parse, or calculate amounts
   with IEEE-754 floating-point values.
2. **No numeric uint64 identifiers.** Arbitrary 64-bit multiplexing identifiers
   stay canonical decimal strings (`Uint64String`), never JavaScript `number`.
3. **Verify chain data.** Incoming transactions/events are untrusted until
   verified against the configured network, contract, asset, transaction
   success, and protocol/event semantics.
4. **At-least-once ingestion.** Each payment insert is keyed by the RPC event ID
   (primary key) and runs in an atomic SQLite transaction; cursor advancement is
   recorded only after a complete verified scan. Retention/cursor gaps and
   malformed matching events fail closed rather than skipping ledgers.
5. **No exposed secrets.** Never commit, log, or return private keys, seeds,
   credentials, tokens, or `.env` values. Use redaction and `.env.example`.
6. **Off-chain is not on-chain.** An attributed off-chain ledger balance is not
   the pooled on-chain asset balance. A CAP-84 `W...` address creates no
   separate on-chain balance.
7. **CAP-84 semantics.** A `W...` address is a contract ID (`C...`) plus a
   `uint64` identifier used as a destination. The SAC credits the underlying
   contract, emits the base address in the `to` topic and `to_muxed_id` in
   event data, and rejects muxed addresses in contract storage keys.

See [Architecture](docs/architecture.md) for how these invariants map to code.

## Who can move money

| Key or secret      | Where it lives           | What it can do                                              |
| ------------------ | ------------------------ | ----------------------------------------------------------- |
| Treasury admin     | The operator's wallet    | Refund, set the reserve and payout address, hand over admin |
| Settlement account | The operator's wallet    | Spend money that was already settled                        |
| API token          | API and web servers      | Read and create records. Cannot move money                  |
| Operator password  | The operator             | Same as the API token, through the console                  |
| Webhook secret     | Worker and your receiver | Sign and verify webhooks                                    |

A break-in on the server cannot move money that is in the treasury. It can show
payers a false address, so protect the web server as you would a payment page.

## Known risks

- The contract is not audited. It runs on testnet only.
- The admin is one account and can refund any amount up to the balance to any
  address. It can also change the payout address at once. A production version
  needs a multi-signature admin and a delay.
- `settle` can be called by anyone at any time. The money always goes to the
  payout address, but the admin cannot choose the moment. Set a reserve to keep
  money available for refunds.
- Paying from Base relies on Circle: on its signature, and on its contracts on both
  chains. The receiver contract that takes the USDC is not audited either.
- Between leaving Base and arriving on Stellar, a payment exists only as a burn that
  Circle signed. Anyone can deliver it, and only to the treasury.
- The number in an address is public on chain. It is random and says nothing
  about the customer, but anyone with the address can see its payments.

## Implemented controls

- **API.** One bearer token, compared in constant time. No CORS, 64 KiB body
  limit, 30 second request limit, `no-store` responses. Production refuses to
  start with example secrets.
- **Console.** `HttpOnly`, `SameSite=Lax`, `Secure` session cookie signed with
  HMAC-SHA256, valid for 12 hours. Failed sign-ins are limited per client, by the
  address the nearest proxy reports. Redirects after sign-in stay on the site.
  Every page and action checks the session again.
- **Public pages.** Checkout shows no customer data. Sandbox invoices are limited
  per visitor and in total, and belong to one separate customer. The updates an
  open checkout asks for are limited per visitor. Read-only sessions are rejected
  by every action that writes.
- **Refunds.** The console refuses, before the wallet is asked, a refund to the
  treasury's own addresses, to the contract that handed over a payment from Base, and
  one signed by an account that is not the admin.
- **Browser signing.** Throwaway testnet keys stay in the tab's session storage.
  Wallet keys never leave the wallet. The content security policy runs only
  scripts that carry a nonce made for that request, and lists the Stellar testnet
  hosts the page may contact. Circle, Base Sepolia and the bundler are on that list
  only when paying from Base is set up.
- **Payments from Base.** Before the payer signs, the page asks the receiver contract
  which treasury it serves and refuses another one. The allowance in the payer's
  wallet is the exact amount. A transaction from a link must name this invoice.
- **Chain data.** Every event is decoded strictly and checked against its
  transaction. Event IDs are unique. Gaps and malformed data stop the worker.
- **Webhooks.** HTTPS only outside the local machine, signed, redirects not
  followed. The URL comes from the environment, never from a request.
- **Treasury.** The console shows the admin, payout address and reserve stored on
  chain. The worker logs a change and sends `treasury.changed`.
- **Logs.** The API redacts credentials. The web server logs neither form values
  nor checkout links.
- **Database.** Migrations run only by command. `pnpm db:backup` makes a
  consistent copy while the app runs, and checks it.

## Secrets and Git practices

- `.env`, `.env.local`, other non-example environment files, local databases,
  generated build outputs, and editor/OS files are gitignored.
- Only `.env.example` and `.env.*.example` placeholders may be committed, and
  they must never contain real credentials. The public testnet contract IDs in
  `.env.example` are on-chain identifiers, not secrets.
- Never paste secrets into commits, issues, logs, prompts, or test fixtures.
  Tests use synthetic values that are obviously non-production.
- Run `gitleaks` before pushing sensitive changes when available:
  `gitleaks dir . --config .gitleaks.toml --redact --verbose`. CI also scans
  full Git history with a pinned gitleaks release.
- Do not rewrite shared history to hide a leaked credential. Rotate/revoke the
  secret first; removing a commit alone does not make it safe.
- `main` accepts only commits that passed CI, from administrators too, and cannot
  be force-pushed. GitHub enforces this. It does not enforce a review, because
  there is one maintainer. Do not bypass required checks.

## Supply chain

- Dependencies use exact versions and committed lockfiles (`pnpm-lock.yaml`,
  `contracts/Cargo.lock`); CI installs with frozen/locked resolution.
- pnpm install scripts are denied unless explicitly allowlisted in
  `pnpm-workspace.yaml`. Review new allowlist entries.
- GitHub Actions are pinned to full commit SHAs, use least-privilege
  `contents: read`, and do not expose repository secrets to pull requests.
- Dependabot proposes grouped weekly updates; upgrades are reviewed and
  verified like code. Protocol/SDK upgrades should be re-checked against
  official Stellar documentation and specs.
- Dependabot does not propose `soroban-sdk` version updates, because a new SDK
  can change the compiled contract. Update it by hand with a new contract release.
