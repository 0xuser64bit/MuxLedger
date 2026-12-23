import { calculateInvoiceBalanceFromPaidTotal, type InvoiceStatus } from '@muxledger/domain';
import { count, desc, eq, sql } from 'drizzle-orm';

import type { DrizzleDatabase } from '../../db/client.js';
import { chainPayments, destinations, invoices, refunds } from '../../db/schema.js';
import { atLeastZero } from '../reconciliation/net-received.js';

export const INVOICE_STATUSES = ['unpaid', 'partial', 'paid', 'overpaid'] as const;
export const ATTRIBUTIONS = ['invoice', 'customer', 'unmatched'] as const;
export type Attribution = (typeof ATTRIBUTIONS)[number];

export const attributionExpression = sql<Attribution>`CASE WHEN ${chainPayments.destinationId} IS NULL THEN 'unmatched' WHEN ${destinations.invoiceId} IS NOT NULL THEN 'invoice' ELSE 'customer' END`;

export interface InvoiceBalance {
  readonly id: string;
  readonly customerId: string;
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
  readonly count: number;
  readonly amount: bigint;
}

export interface CustomerBalance {
  invoiceCount: number;
  received: bigint;
  outstanding: bigint;
}

export interface Balances {
  /** Newest first. */
  readonly invoices: readonly InvoiceBalance[];
  readonly invoiceTotals: Readonly<Record<InvoiceStatus, InvoiceTotals>>;
  readonly customers: ReadonlyMap<string, CustomerBalance>;
  readonly payments: Readonly<Record<Attribution, PaymentTotals>>;
}

export function sumInvoices(rows: Iterable<InvoiceBalance>): Record<InvoiceStatus, InvoiceTotals> {
  const empty = () => ({ count: 0, expected: 0n, received: 0n, outstanding: 0n });
  const totals = { unpaid: empty(), partial: empty(), paid: empty(), overpaid: empty() };
  for (const row of rows) {
    const total = totals[row.status];
    total.count += 1;
    total.expected += BigInt(row.amountMinor);
    total.received += BigInt(row.paidAmountMinor);
    total.outstanding += BigInt(row.outstandingAmountMinor);
  }
  return totals;
}

export function paymentTotals(
  rows: readonly { attribution: Attribution; count: number; amountMinor: string }[],
): Record<Attribution, PaymentTotals> {
  const total = (attribution: Attribution): PaymentTotals => {
    const row = rows.find((candidate) => candidate.attribution === attribution);
    return { count: row?.count ?? 0, amount: BigInt(row?.amountMinor ?? 0) };
  };
  return {
    invoice: total('invoice'),
    customer: total('customer'),
    unmatched: total('unmatched'),
  };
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
  // Reads every payment once. All other totals follow from the total per address.
  const paid = db
    .select({
      destinationId: chainPayments.destinationId,
      count: count(),
      amountMinor: sql<string>`muxledger_sum_amounts(${chainPayments.amountMinor})`,
    })
    .from(chainPayments)
    .groupBy(chainPayments.destinationId)
    .all();
  const refunded = new Map(
    db
      .select({
        destinationId: chainPayments.destinationId,
        amountMinor: sql<string>`muxledger_sum_amounts(${refunds.amountMinor})`,
      })
      .from(refunds)
      .innerJoin(chainPayments, eq(refunds.paymentRef, chainPayments.paymentRef))
      .groupBy(chainPayments.destinationId)
      .all()
      .map((row) => [row.destinationId, BigInt(row.amountMinor)]),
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

  const payments = {
    invoice: { count: 0, amount: 0n },
    customer: { count: 0, amount: 0n },
    unmatched: { count: 0, amount: 0n },
  };
  const byInvoice = new Map<string, bigint>();
  const byCustomer = new Map<string, bigint>();
  for (const row of paid) {
    const owner = row.destinationId === null ? undefined : owners.get(row.destinationId);
    const amount = BigInt(row.amountMinor);
    const total =
      payments[owner ? (owner.invoiceId === null ? 'customer' : 'invoice') : 'unmatched'];
    total.count += row.count;
    total.amount += amount;
    if (owner) {
      const net = amount - (refunded.get(row.destinationId) ?? 0n);
      byCustomer.set(owner.customerId, (byCustomer.get(owner.customerId) ?? 0n) + net);
      if (owner.invoiceId !== null) {
        byInvoice.set(owner.invoiceId, (byInvoice.get(owner.invoiceId) ?? 0n) + net);
      }
    }
  }

  const customers = new Map<string, CustomerBalance>();
  for (const [id, net] of byCustomer) {
    customers.set(id, { invoiceCount: 0, received: atLeastZero(net), outstanding: 0n });
  }
  const rows = db
    .select({
      id: invoices.id,
      customerId: invoices.customerId,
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
  for (const row of rows) {
    const customer = customers.get(row.customerId) ?? {
      invoiceCount: 0,
      received: 0n,
      outstanding: 0n,
    };
    customer.invoiceCount += 1;
    customer.outstanding += BigInt(row.outstandingAmountMinor);
    customers.set(row.customerId, customer);
  }

  return { invoices: rows, invoiceTotals: sumInvoices(rows), customers, payments };
}
