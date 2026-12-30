# Security

MuxLedger runs on testnet and is not audited. Its servers hold no Stellar keys.
Payments, settlements and refunds are signed in the browser.

## Report a vulnerability

Use [private vulnerability reporting](https://github.com/0xuser64bit/MuxLedger/security/advisories/new)
on GitHub, not a public issue. Say how to reproduce it and what it affects. Leave out
keys, tokens and customer data.

## Who can move money

| Key or secret     | Where it lives           | What it can do                                              |
| ----------------- | ------------------------ | ----------------------------------------------------------- |
| Treasury admin    | The operator's wallet    | Refund, set the reserve and payout address, hand over admin |
| Payout account    | The operator's wallet    | Spend money that was already settled                        |
| API token         | API and web servers      | Read and create records. Cannot move money                  |
| Operator password | The operator             | Same as the API token, through the console                  |
| Webhook secret    | Worker and your receiver | Sign and verify webhooks                                    |

A break-in on the server cannot move money that is in the treasury. It can show
payers a false address, so protect the web server as you would a payment page.

## Known risks

- The admin is one account. It can refund up to the balance to any address, and change
  the payout address at once. A production version needs a multi-signature admin and a
  delay.
- Anyone can call `settle` at any time. The money always goes to the payout address, but
  the admin cannot choose the moment. Set a reserve to keep money back for refunds.
- Paying from Base relies on Circle's signature and its contracts on both chains.
  Between leaving Base and arriving on Stellar, a payment exists only as a burn that
  Circle signed. Anyone can deliver it, and only to the treasury.
- The number in an address is public on chain. It is random and says nothing about the
  customer, but anyone with the address can see its payments.

## Controls

- **Chain data.** Every event is decoded strictly and checked against its transaction.
  Event IDs are unique. Gaps and malformed data stop the worker.
- **API.** One bearer token, compared in constant time. No CORS, a 64 KiB body limit and
  a 30 second request limit. Production refuses to start with the example secrets.
- **Console.** A signed `HttpOnly`, `SameSite=Lax`, `Secure` session cookie, valid for 12
  hours. Failed sign-ins are limited per client. Every page and action checks the
  session again, and read-only sessions cannot write.
- **Public pages.** Checkout shows no customer data. Test invoices are limited per
  visitor and in total.
- **Browser signing.** Throwaway testnet keys stay in the tab's session storage. Wallet
  keys never leave the wallet. Pages run only scripts that carry a nonce made for that
  request.
- **Refunds.** Before the wallet is asked, the console refuses a refund to the treasury's
  own addresses, to the contract that handed over a payment from Base, and one signed by
  an account that is not the admin.
- **Payments from Base.** Before the payer signs, the page asks the receiver contract
  which treasury it serves and refuses another one. The allowance is the exact amount.
- **Webhooks.** HTTPS only outside the local machine, signed, redirects not followed.
- **Supply chain.** Exact versions and lockfiles, install scripts denied by default,
  GitHub Actions pinned to commits, and a gitleaks scan of the full history in CI.
