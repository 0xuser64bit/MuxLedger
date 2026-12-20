import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/**
 * Drizzle schema for MuxLedger's off-chain SQLite database.
 *
 * Identifiers and Stellar addresses are canonical TEXT. Amounts are exact
 * integer base units stored as canonical decimal TEXT; never REAL. Histories
 * are append-only for destinations and payments; foreign keys restrict deletes.
 */
export const customers = sqliteTable(
  'customers',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    externalRef: text('external_ref').unique(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('customers_created_at_id_idx').on(table.createdAt, table.id)],
);

export const invoices = sqliteTable(
  'invoices',
  {
    id: text('id').primaryKey(),
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    reference: text('reference').notNull().unique(),
    assetContractId: text('asset_contract_id').notNull(),
    amountMinor: text('amount_minor').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('invoices_customer_id_idx').on(table.customerId),
    index('invoices_created_at_id_idx').on(table.createdAt, table.id),
  ],
);

export const destinations = sqliteTable(
  'destinations',
  {
    id: text('id').primaryKey(),
    contractId: text('contract_id').notNull(),
    muxedId: text('muxed_id').notNull(),
    address: text('address').notNull().unique(),
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    invoiceId: text('invoice_id').references(() => invoices.id, { onDelete: 'restrict' }),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('destinations_contract_muxed_id_unique').on(table.contractId, table.muxedId),
    index('destinations_customer_id_idx').on(table.customerId),
    index('destinations_invoice_id_idx').on(table.invoiceId),
    index('destinations_created_at_id_idx').on(table.createdAt, table.id),
  ],
);

export const chainPayments = sqliteTable(
  'chain_payments',
  {
    eventId: text('event_id').primaryKey(),
    contractId: text('contract_id').notNull(),
    assetContractId: text('asset_contract_id').notNull(),
    muxedId: text('muxed_id').notNull(),
    destinationId: text('destination_id').references(() => destinations.id, {
      onDelete: 'restrict',
    }),
    fromAddress: text('from_address').notNull(),
    amountMinor: text('amount_minor').notNull(),
    txHash: text('tx_hash').notNull(),
    ledger: integer('ledger').notNull(),
    transactionIndex: integer('transaction_index').notNull(),
    operationIndex: integer('operation_index').notNull(),
    eventLedgerClosedAt: text('event_ledger_closed_at').notNull(),
    ingestedAt: text('ingested_at').notNull(),
  },
  (table) => [
    index('chain_payments_contract_muxed_id_idx').on(table.contractId, table.muxedId),
    index('chain_payments_destination_id_idx').on(table.destinationId),
    index('chain_payments_ledger_idx').on(table.ledger),
    index('chain_payments_newest_idx').on(
      table.ledger,
      table.transactionIndex,
      table.operationIndex,
      table.eventId,
    ),
  ],
);

export const ingestionCursors = sqliteTable('ingestion_cursors', {
  streamKey: text('stream_key').primaryKey(),
  nextLedger: integer('next_ledger').notNull(),
  updatedAt: text('updated_at').notNull(),
  lastPolledAt: text('last_polled_at'),
  lastPollStatus: text('last_poll_status'),
  lastPollErrorCode: text('last_poll_error_code'),
  latestLedger: integer('latest_ledger'),
  oldestLedger: integer('oldest_ledger'),
});
