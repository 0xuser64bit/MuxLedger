import { index, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/**
 * Drizzle schema for MuxLedger's off-chain SQLite database.
 *
 * Identifiers and Stellar addresses are canonical TEXT. Amounts are exact
 * integer base units stored as canonical decimal TEXT; never REAL. Histories
 * are append-only for destinations and payments; foreign keys restrict deletes.
 */
export const customers = sqliteTable('customers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  externalRef: text('external_ref').unique(),
  createdAt: text('created_at').notNull(),
});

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
  (table) => [index('invoices_customer_id_idx').on(table.customerId)],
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
  ],
);
