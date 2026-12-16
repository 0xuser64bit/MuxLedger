/**
 * Drizzle schema for MuxLedger's off-chain SQLite database.
 *
 * The foundation intentionally defines no product tables. Add tables only as
 * part of a scoped product change, generate SQL with `pnpm db:generate`, review
 * it, commit the migration, and apply it explicitly with `pnpm db:migrate`.
 *
 * Store Stellar addresses and uint64 identifiers as canonical TEXT, and exact
 * integer amounts as TEXT (or verified-range integer columns). Never use REAL
 * for financial values.
 */
export const schema = {};
