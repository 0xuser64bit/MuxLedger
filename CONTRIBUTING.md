# Contributing

Thank you for helping. Small, focused pull requests are the easiest to review.
Please open an issue first for anything that changes how money or addresses work.

Report security problems privately, as described in [SECURITY.md](SECURITY.md).

## Set up

You need Node.js 26 and pnpm 12.18.

```bash
pnpm install --frozen-lockfile
pnpm demo
```

The parts can also run by themselves; see
[Environment variables](README.md#environment-variables).

## Before you open a pull request

| Command                | When                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm verify`          | Always. Format, lint, types, unit tests, builds                                                                                                   |
| `pnpm test:e2e`        | Changes to the web app or API. First run `pnpm exec playwright install`                                                                           |
| `pnpm demo:check`      | Changes to the worker, `packages/stellar` or the contract. Uses testnet. Add `--stablecoin` for an issued asset, `--base` for a payment from Base |
| `pnpm contracts:check` | Changes to the contract. Needs Rust 1.99.1 and Stellar CLI 30.1.0                                                                                 |

## Rules

- Read the [working rules](docs/architecture.md#working-rules) first. They protect
  the money, and are easy to break by accident.
- A change to behavior comes with a test that fails without it.
- A new or changed route goes into [`docs/openapi.json`](docs/openapi.json). A test
  fails until it matches.
- Change the database by editing `apps/api/src/db/schema.ts` and running
  `pnpm db:generate`. Never edit a migration that was released. Prefer adding
  columns that may be empty, so that a release can be rolled back.
- Avoid new dependencies. If one is needed, say why, and pin its exact version.
- Text in the product is short, plain and honest. Comments say why, not what.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org).
- Add what users or operators will notice to [CHANGELOG.md](CHANGELOG.md).
