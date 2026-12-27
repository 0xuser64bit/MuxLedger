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
    /** SHA-256 of `event_id`: how the treasury contract names a payment. */
    paymentRef: text('payment_ref'),
  },
  (table) => [
    uniqueIndex('chain_payments_payment_ref_unique').on(table.paymentRef),
    index('chain_payments_contract_muxed_id_idx').on(table.contractId, table.muxedId),
    // With the amount, a total per address is read from the index alone.
    index('chain_payments_destination_amount_idx').on(table.destinationId, table.amountMinor),
    index('chain_payments_ledger_idx').on(table.ledger),
    index('chain_payments_newest_idx').on(
      table.ledger,
      table.transactionIndex,
      table.operationIndex,
      table.eventId,
    ),
  ],
);

/** Treasury balance changes that are not payments to a deposit address. */
export const treasuryMovements = sqliteTable(
  'treasury_movements',
  {
    eventId: text('event_id').primaryKey(),
    contractId: text('contract_id').notNull(),
    assetContractId: text('asset_contract_id').notNull(),
    direction: text('direction', { enum: ['in', 'out', 'clawback'] }).notNull(),
    counterparty: text('counterparty').notNull(),
    amountMinor: text('amount_minor').notNull(),
    txHash: text('tx_hash').notNull(),
    ledger: integer('ledger').notNull(),
    eventLedgerClosedAt: text('event_ledger_closed_at').notNull(),
    ingestedAt: text('ingested_at').notNull(),
  },
  (table) => [
    index('treasury_movements_ledger_idx').on(table.ledger, table.eventId),
    index('treasury_movements_tx_hash_idx').on(table.txHash),
  ],
);

/** Refunds announced by the treasury contract, linked to payments by reference. */
export const refunds = sqliteTable(
  'refunds',
  {
    eventId: text('event_id').primaryKey(),
    contractId: text('contract_id').notNull(),
    assetContractId: text('asset_contract_id').notNull(),
    paymentRef: text('payment_ref').notNull(),
    toAddress: text('to_address').notNull(),
    amountMinor: text('amount_minor').notNull(),
    txHash: text('tx_hash').notNull(),
    ledger: integer('ledger').notNull(),
    eventLedgerClosedAt: text('event_ledger_closed_at').notNull(),
    ingestedAt: text('ingested_at').notNull(),
  },
  (table) => [
    uniqueIndex('refunds_contract_payment_ref_unique').on(table.contractId, table.paymentRef),
    index('refunds_tx_hash_idx').on(table.txHash),
  ],
);

/** Outbox written in the same transaction as the ledger change it reports. */
export const webhookDeliveries = sqliteTable(
  'webhook_deliveries',
  {
    id: text('id').primaryKey(),
    eventType: text('event_type').notNull(),
    payload: text('payload').notNull(),
    status: text('status', { enum: ['pending', 'delivered', 'failed'] }).notNull(),
    attempts: integer('attempts').notNull(),
    nextAttemptAt: text('next_attempt_at').notNull(),
    lastResponse: text('last_response'),
    createdAt: text('created_at').notNull(),
    deliveredAt: text('delivered_at'),
  },
  (table) => [
    index('webhook_deliveries_due_idx').on(table.status, table.nextAttemptAt),
    index('webhook_deliveries_created_at_idx').on(table.createdAt),
  ],
);

export const ingestionCursors = sqliteTable('ingestion_cursors', {
  streamKey: text('stream_key').primaryKey(),
  nextLedger: integer('next_ledger'),
  updatedAt: text('updated_at').notNull(),
  lastPolledAt: text('last_polled_at'),
  lastPollStatus: text('last_poll_status'),
  lastPollErrorCode: text('last_poll_error_code'),
  latestLedger: integer('latest_ledger'),
  oldestLedger: integer('oldest_ledger'),
  /** On-chain treasury balance read after the last scan; null if not verified. */
  balanceMinor: text('balance_minor'),
  balanceModifiedLedger: integer('balance_modified_ledger'),
  balanceCheckedAt: text('balance_checked_at'),
  /** Who controls the treasury and where it pays out, as last read from the chain. */
  treasuryAdmin: text('treasury_admin'),
  treasurySettlementAddress: text('treasury_settlement_address'),
  treasuryReserveMinor: text('treasury_reserve_minor'),
});
