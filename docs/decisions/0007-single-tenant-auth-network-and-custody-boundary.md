# ADR 0007: Single-Tenant Auth, Testnet Scope, and No Custody

- Status: Accepted
- Date: 2026-12-16

## Context

The foundation established health, configuration, persistence, and Stellar
primitives but no product boundary. The initial product slice needs an
authentication model, a network/contract/asset configuration boundary, and a
clear custody decision before any issuance or ingestion endpoint exists.

The product scope is one Stellar testnet contract, one supported SAC asset, and
off-chain attribution. The team is not yet building a multi-user SaaS,
custodianship, transaction signing, or mainnet operations.

Official behavior checked against the Stellar documentation MCP:

- CAP-84 muxed contract addresses (`W...`) are destinations understood by the
  Stellar Asset Contract `transfer` function; they do not create on-chain
  accounts, storage entries, or balances.
- A contract invocation cannot carry a transaction memo; the muxed ID is
  reported by the SAC event as `to_muxed_id`.
- Stellar RPC exposes recent event/transaction history in a bounded retention
  window (default roughly 7 days) and provides `getHealth` to inspect
  `latestLedger`/`oldestLedger`.

## Decision

### Single-tenant deployment with one operator token

- One MuxLedger deployment serves one business/operator boundary. There are no
  user accounts, login sessions, roles, password reset, or tenant columns in
  this slice.
- All `/v1/*` endpoints require `Authorization: Bearer <API_ACCESS_TOKEN>`.
  `API_ACCESS_TOKEN` is a required environment secret of 32–512 non-whitespace
  characters. Comparison hashes both values with SHA-256 and uses
  `crypto.timingSafeEqual`, avoiding length/early-exit leaks.
- Missing or incorrect credentials return HTTP 401 with the standard error
  envelope and `WWW-Authenticate: Bearer`; the API does not distinguish missing
  versus invalid tokens and never logs the header or token.
- `/health` and `/ready` remain unauthenticated operational probes and expose no
  product data. CORS is not enabled.
- Production configuration rejects the documented example token and example
  contract addresses so placeholder values cannot silently reach production.
- This token authenticates an operator to the **off-chain API only**. It is not
  a signing key, does not authorize on-chain actions, and grants access to all
  data in the single-tenant instance.

### Testnet-only, one contract, one asset

- `STELLAR_NETWORK` accepts only `testnet` (default). No mainnet code path is
  configuration-selectable.
- Required configuration:
  - `STELLAR_CONTRACT_ID`: the pooled contract address (`C...`) whose
    underlying contract receives the supported asset and appears in the SAC
    event `to` topic.
  - `STELLAR_ASSET_CONTRACT_ID`: the SAC contract address (`C...`) that emits
    the events being ingested.
- Both values are validated as contract addresses through the official Stellar
  SDK adapter. They are recorded on product rows so history remains auditable
  if configuration changes between deployments.
- `STELLAR_RPC_URL` must be HTTPS, except HTTP is allowed for loopback hosts
  (`localhost`, `127.0.0.1`, `::1`) for local development and tests.
- `INGESTION_ENABLED` defaults to `false`. Operators explicitly enable the
  worker poller only after setting real contract, asset, and RPC values.

### No custody, signing, or transaction submission

MuxLedger does not generate or store private keys, sign transactions, submit
payments, sponsor fees, or operate the pooled contract. Customers pay the issued
`W...` destination using their own wallets/tools and the SAC. The API token is
an application credential only; compromise cannot move on-chain funds.

## Consequences

- Every deployment with multiple users or businesses requires a future ADR for
  identity, tenant isolation, per-tenant keys, and authorization. Do not bolt
  tenant filtering onto this single-tenant schema without that design.
- Rotating `API_ACCESS_TOKEN` requires a restart/redeployment; zero-downtime
  dual-token rotation is deferred.
- Losing the token requires an operator environment change, not account
  recovery. Token issuance/storage is the deployment platform's responsibility.
- Mainnet support, custom asset onboarding, and multi-contract operation are
  explicit future work with new ADRs and operational controls.
- No on-chain write path exists in this slice, so there are no signer or
  custody risks to mitigate inside MuxLedger.

## Alternatives considered

- **Full user auth/RBAC/OAuth now:** rejected for a single-operator initial
  slice; it adds sessions, credential storage, and authorization complexity
  without a second role or tenant to protect.
- **Unauthenticated API on localhost only:** rejected; misconfiguration could
  expose issuance/reconciliation data, and tests should exercise the production
  auth path.
- **Multiple static API keys/roles:** deferred until operator roles exist.
- **Signing/submitting transfers from the backend:** rejected; MuxLedger is not
  a custodian/wallet.
- **Configurable mainnet toggle:** rejected; testnet-first is a deliberate risk
  boundary. Mainnet needs new deployment, key, and compliance decisions.
