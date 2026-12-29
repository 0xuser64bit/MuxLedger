import { calculateInvoiceBalanceFromPaidTotal, type InvoiceStatus } from '@muxledger/domain';
import { count, desc, sql } from 'drizzle-orm';

import type { DrizzleDatabase } from '../../db/client.js';
import { chainPayments, destinations, invoices, refunds } from '../../db/schema.js';
import { atLeastZero, isRefundOfPayment } from '../reconciliation/net-received.js';

export const INVOICE_STATUSES = ['unpaid', 'partial', 'paid', 'overpaid'] as const;
export const ATTRIBUTIONS = ['invoice', 'customer', 'unmatched'] as const;
export type Attribution = (typeof ATTRIBUTIONS)[number];

export const attributionExpression = sql<Attribution>`CASE WHEN ${chainPayments.destinationId} IS NULL THEN 'unmatched' WHEN ${destinations.invoiceId} IS NOT NULL THEN 'invoice' ELSE 'customer' END`;

export interface InvoiceBalance {
  readonly id: string;
  readonly customerId: string;
  readonly assetContractId: string;
  readonly amountMinor: string;
  readonly paidAmountMinor: string;
  readonly outstandingAmountMinor: string;
  readonly status: InvoiceStatus;
}

export interface InvoiceTotals {
  count: number;
  expected: bigint;
  received: bigint;
  outstanding: bigint;
}

export interface PaymentTotals {
  count: number;
  amount: bigint;
}

export interface CustomerBalance {
  received: bigint;
  outstanding: bigint;
}

/**
 * Amounts by asset contract ID. A sum over two assets means nothing, so amounts
 * are kept apart from the first addition on. Only counts may be added up.
 */
export type ByAsset<T> = ReadonlyMap<string, T>;

export interface Balances {
  /** Newest first. */
  readonly invoices: readonly InvoiceBalance[];
  readonly invoiceTotals: ByAsset<Readonly<Record<InvoiceStatus, InvoiceTotals>>>;
  readonly invoiceCounts: ReadonlyMap<string, number>;
  readonly customers: ReadonlyMap<string, ByAsset<CustomerBalance>>;
  readonly payments: ByAsset<Readonly<Record<Attribution, PaymentTotals>>>;
}

/** Returns what `map` holds for `key`, after putting `create()` there if that is nothing. */
function getOrAdd<K, V>(map: Map<K, V>, key: K, create: () => V): V {
  const existing = map.get(key);
  if (existing !== undefined) {
    return existing;
  }
  const created = create();
  map.set(key, created);
  return created;
}

export function sumInvoices(
  rows: Iterable<InvoiceBalance>,
): ByAsset<Record<InvoiceStatus, InvoiceTotals>> {
  const empty = () => ({ count: 0, expected: 0n, received: 0n, outstanding: 0n });
  const byAsset = new Map<string, Record<InvoiceStatus, InvoiceTotals>>();
  for (const row of rows) {
    const total = getOrAdd(byAsset, row.assetContractId, () => ({
      unpaid: empty(),
      partial: empty(),
      paid: empty(),
      overpaid: empty(),
    }))[row.status];
    total.count += 1;
    total.expected += BigInt(row.amountMinor);
    total.received += BigInt(row.paidAmountMinor);
    total.outstanding += BigInt(row.outstandingAmountMinor);
  }
  return byAsset;
}

export function paymentTotals(
  rows: Iterable<{
    readonly assetContractId: string;
    readonly attribution: Attribution;
    readonly count: number;
    readonly amountMinor: string;
  }>,
): ByAsset<Record<Attribution, PaymentTotals>> {
  const empty = () => ({ count: 0, amount: 0n });
  const byAsset = new Map<string, Record<Attribution, PaymentTotals>>();
  for (const row of rows) {
    const total = getOrAdd(byAsset, row.assetContractId, () => ({
      invoice: empty(),
      customer: empty(),
      unmatched: empty(),
    }))[row.attribution];
    total.count += row.count;
    total.amount += BigInt(row.amountMinor);
  }
  return byAsset;
}

/**
 * Balances of the whole ledger, derived from its rows. Invoices, payments and
 * refunds are only ever added, so the result stays valid until one of those
 * tables has a new row. Call `read` inside the transaction that uses the result.
 */
export class BalanceReader {
  private cached: { readonly version: string; readonly balances: Balances } | null = null;

  read(db: Pick<DrizzleDatabase, 'select' | 'get'>): Balances {
    const { version } = db.get<{ version: string }>(sql`SELECT
      coalesce((SELECT max(rowid) FROM ${invoices}), 0) || '/' ||
      coalesce((SELECT max(rowid) FROM ${chainPayments}), 0) || '/' ||
      coalesce((SELECT max(rowid) FROM ${refunds}), 0) AS version`);
    if (this.cached?.version !== version) {
      this.cached = { version, balances: derive(db) };
    }
    return this.cached.balances;
  }
}

function derive(db: Pick<DrizzleDatabase, 'select'>): Balances {
  // Reads every payment once. All other totals follow from the total per address
  // and asset. A customer's own address takes any asset, an invoice's only its own.
  const paid = db
    .select({
      destinationId: chainPayments.destinationId,
      assetContractId: chainPayments.assetContractId,
      count: count(),
      amountMinor: sql<string>`muxledger_sum_amounts(${chainPayments.amountMinor})`,
    })
    .from(chainPayments)
    .groupBy(chainPayments.destinationId, chainPayments.assetContractId)
    .all();
  const addressAndAsset = (row: { destinationId: string | null; assetContractId: string }) =>
    `${row.destinationId ?? ''}/${row.assetContractId}`;
  const refunded = new Map(
    db
      .select({
        destinationId: chainPayments.destinationId,
        assetContractId: chainPayments.assetContractId,
        amountMinor: sql<string>`muxledger_sum_amounts(${refunds.amountMinor})`,
      })
      .from(refunds)
      .innerJoin(chainPayments, isRefundOfPayment)
      .groupBy(chainPayments.destinationId, chainPayments.assetContractId)
      .all()
      .map((row) => [addressAndAsset(row), BigInt(row.amountMinor)]),
  );
  const owners = new Map(
    db
      .select({
        id: destinations.id,
        customerId: destinations.customerId,
        invoiceId: destinations.invoiceId,
      })
      .from(destinations)
      .all()
      .map((row) => [row.id, row]),
  );

  const ownerOf = ({ destinationId }: { readonly destinationId: string | null }) =>
    destinationId === null ? undefined : owners.get(destinationId);
  const payments = paymentTotals(
    paid.map((row) => {
      const owner = ownerOf(row);
      const attribution = owner ? (owner.invoiceId === null ? 'customer' : 'invoice') : 'unmatched';
      return { ...row, attribution };
    }),
  );

  const customers = new Map<string, Map<string, CustomerBalance>>();
  const balanceOf = (customerId: string, assetContractId: string): CustomerBalance =>
    getOrAdd(
      getOrAdd(customers, customerId, () => new Map<string, CustomerBalance>()),
      assetContractId,
      () => ({ received: 0n, outstanding: 0n }),
    );
  const byInvoice = new Map<string, bigint>();
  for (const row of paid) {
    const owner = ownerOf(row);
    if (owner) {
      const net = BigInt(row.amountMinor) - (refunded.get(addressAndAsset(row)) ?? 0n);
      balanceOf(owner.customerId, row.assetContractId).received += net;
      if (owner.invoiceId !== null) {
        byInvoice.set(owner.invoiceId, (byInvoice.get(owner.invoiceId) ?? 0n) + net);
      }
    }
  }
  for (const byAsset of customers.values()) {
    for (const balance of byAsset.values()) {
      balance.received = atLeastZero(balance.received);
    }
  }
  const rows = db
    .select({
      id: invoices.id,
      customerId: invoices.customerId,
      assetContractId: invoices.assetContractId,
      amountMinor: invoices.amountMinor,
    })
    .from(invoices)
    .orderBy(desc(invoices.createdAt), desc(invoices.id))
    .all()
    .map((row) => ({
      ...row,
      ...calculateInvoiceBalanceFromPaidTotal(
        row.amountMinor,
        atLeastZero(byInvoice.get(row.id) ?? 0n).toString(),
      ),
    }));
  const invoiceCounts = new Map<string, number>();
  for (const row of rows) {
    invoiceCounts.set(row.customerId, (invoiceCounts.get(row.customerId) ?? 0) + 1);
    balanceOf(row.customerId, row.assetContractId).outstanding += BigInt(
      row.outstandingAmountMinor,
    );
  }

  return { invoices: rows, invoiceTotals: sumInvoices(rows), invoiceCounts, customers, payments };
}
