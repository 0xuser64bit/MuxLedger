import {
  calculateInvoiceBalanceFromPaidTotal,
  formatNonNegativeInteger,
  type InvoiceStatus,
} from '@muxledger/domain';
import {
  and,
  asc,
  count,
  desc,
  eq,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from 'drizzle-orm';

import type { DatabaseClient, DrizzleDatabase } from '../../db/client.js';
import { chainPayments, customers, destinations, invoices } from '../../db/schema.js';
import type { CustomerRecord } from '../customers/service.js';
import type { DestinationRecord } from '../destinations/service.js';
import type { PaymentRecord, ReconciledInvoice } from '../reconciliation/service.js';

export const DEFAULT_PAGE_LIMIT = 25;
export const MAX_PAGE_LIMIT = 100;

function compareUnsignedDecimal(left: string, right: string): number {
  if (left.length !== right.length) {
    return left.length < right.length ? -1 : 1;
  }
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

function matches(column: SQLWrapper, query: string): SQL {
  return sql`muxledger_contains(${column}, ${query}) = 1`;
}

function searchCondition(
  columns: readonly SQLWrapper[],
  query: string | undefined,
): SQL | undefined {
  if (query === undefined) {
    return undefined;
  }
  return or(...columns.map((column) => matches(column, query)));
}

function sumAggregate(column: SQLWrapper): SQL<string | null> {
  return sql<string | null>`muxledger_sum_amounts(${column})`;
}

const ATTRIBUTION_EXPRESSION = sql<string>`CASE WHEN ${chainPayments.destinationId} IS NULL THEN 'unmatched' WHEN ${destinations.invoiceId} IS NOT NULL THEN 'invoice' ELSE 'customer' END`;

export interface PageOptions {
  readonly limit?: number | undefined;
  readonly offset?: number | undefined;
}

export interface CustomerListQuery extends PageOptions {
  readonly q?: string | undefined;
}

export interface InvoiceListQuery extends PageOptions {
  readonly q?: string | undefined;
  readonly status?: InvoiceStatus | undefined;
}

export interface DestinationListQuery extends PageOptions {
  readonly q?: string | undefined;
}

export interface PaymentListQuery extends PageOptions {
  readonly q?: string | undefined;
  readonly attribution?: 'invoice' | 'customer' | 'unmatched' | undefined;
}

export interface CustomerListItem extends CustomerRecord {
  readonly invoiceCount: number;
  readonly receivedAmountMinor: string;
  readonly outstandingAmountMinor: string;
}

export interface CustomersPageResult {
  readonly items: CustomerListItem[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
  readonly totals: {
    readonly receivedAmountMinor: string;
    readonly outstandingAmountMinor: string;
  };
}

export interface InvoiceListItem extends ReconciledInvoice {
  readonly customerName: string;
}

export interface InvoicesPageResult {
  readonly items: InvoiceListItem[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
  readonly counts: Readonly<Record<InvoiceStatus | 'all', number>>;
  readonly totals: {
    readonly expectedAmountMinor: string;
    readonly receivedAmountMinor: string;
    readonly outstandingAmountMinor: string;
  };
}

export interface DestinationListItem extends DestinationRecord {
  readonly customerName: string;
  readonly invoiceReference: string | null;
}

export interface DestinationsPageResult {
  readonly items: DestinationListItem[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
  readonly counts: {
    readonly invoiceLinked: number;
    readonly customerOnly: number;
  };
}

export interface PaymentListItem extends PaymentRecord {
  readonly customerName: string | null;
  readonly invoiceReference: string | null;
}

export interface PaymentsPageResult {
  readonly items: PaymentListItem[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
  readonly counts: {
    readonly all: number;
    readonly invoice: number;
    readonly customer: number;
    readonly unmatched: number;
  };
  readonly filteredAmountMinor: string;
}

export interface OverviewResult {
  readonly counts: {
    readonly customers: number;
    readonly invoices: number;
    readonly destinations: number;
    readonly payments: number;
    readonly unmatchedPayments: number;
    readonly invoiceAttributedPayments: number;
    readonly openInvoices: number;
  };
  readonly totals: {
    readonly expectedAmountMinor: string;
    readonly collectedAmountMinor: string;
    readonly outstandingAmountMinor: string;
  };
  readonly recentPayments: PaymentListItem[];
  readonly attentionInvoices: InvoiceListItem[];
}

interface InvoiceAmountRow {
  readonly id: string;
  readonly amountMinor: string;
}

/**
 * Read-model queries for the operator console. All financial aggregation uses
 * exact decimal strings/bigint (including the SQLite custom aggregate), never
 * floating point. The existing resource endpoints remain unchanged for API
 * consumers; these views add server-side search, pagination, joined display
 * labels, and aggregate totals so pages do not download entire tables.
 */
export class OperatorViewService {
  private readonly db: DrizzleDatabase;

  constructor({ database }: { readonly database: DatabaseClient }) {
    this.db = database.db;
  }

  private pageOptions(options: PageOptions): { limit: number; offset: number } {
    return {
      limit: options.limit ?? DEFAULT_PAGE_LIMIT,
      offset: options.offset ?? 0,
    };
  }

  private paidByInvoice(): Map<string, string> {
    const rows = this.db
      .select({
        invoiceId: destinations.invoiceId,
        paidAmountMinor: sumAggregate(chainPayments.amountMinor),
      })
      .from(chainPayments)
      .innerJoin(destinations, eq(chainPayments.destinationId, destinations.id))
      .where(isNotNull(destinations.invoiceId))
      .groupBy(destinations.invoiceId)
      .all();

    const paid = new Map<string, string>();
    for (const row of rows) {
      if (row.invoiceId !== null && row.paidAmountMinor !== null) {
        paid.set(row.invoiceId, row.paidAmountMinor);
      }
    }
    return paid;
  }

  private receivedByCustomer(): Map<string, string> {
    const rows = this.db
      .select({
        customerId: destinations.customerId,
        receivedAmountMinor: sumAggregate(chainPayments.amountMinor),
      })
      .from(chainPayments)
      .innerJoin(destinations, eq(chainPayments.destinationId, destinations.id))
      .groupBy(destinations.customerId)
      .all();

    const received = new Map<string, string>();
    for (const row of rows) {
      if (row.receivedAmountMinor !== null) {
        received.set(row.customerId, row.receivedAmountMinor);
      }
    }
    return received;
  }

  private invoiceBalances(
    rows: readonly InvoiceAmountRow[],
    paidByInvoice: ReadonlyMap<string, string>,
  ): Map<
    string,
    { paidAmountMinor: string; outstandingAmountMinor: string; status: InvoiceStatus }
  > {
    const balances = new Map<
      string,
      { paidAmountMinor: string; outstandingAmountMinor: string; status: InvoiceStatus }
    >();
    for (const row of rows) {
      const balance = calculateInvoiceBalanceFromPaidTotal(
        row.amountMinor,
        paidByInvoice.get(row.id) ?? '0',
      );
      balances.set(row.id, balance);
    }
    return balances;
  }

  /**
   * Aggregates invoice count/outstanding per customer from all invoices. Used
   * by the customers list and overview without per-row queries.
   */
  private customerInvoiceStats(): {
    readonly invoiceCounts: Map<string, number>;
    readonly outstandingByCustomer: Map<string, bigint>;
  } {
    const rows = this.db
      .select({
        id: invoices.id,
        customerId: invoices.customerId,
        amountMinor: invoices.amountMinor,
      })
      .from(invoices)
      .all();
    const paidByInvoice = this.paidByInvoice();
    const balances = this.invoiceBalances(rows, paidByInvoice);
    const invoiceCounts = new Map<string, number>();
    const outstandingByCustomer = new Map<string, bigint>();

    for (const row of rows) {
      invoiceCounts.set(row.customerId, (invoiceCounts.get(row.customerId) ?? 0) + 1);
      const balance = balances.get(row.id);
      if (balance) {
        const current = outstandingByCustomer.get(row.customerId) ?? 0n;
        outstandingByCustomer.set(row.customerId, current + BigInt(balance.outstandingAmountMinor));
      }
    }

    return {
      invoiceCounts,
      outstandingByCustomer,
    };
  }

  private paymentCountsByAttribution(query: string | undefined): {
    all: number;
    invoice: number;
    customer: number;
    unmatched: number;
  } {
    const condition = searchCondition(
      [
        chainPayments.txHash,
        chainPayments.fromAddress,
        chainPayments.eventId,
        chainPayments.muxedId,
        invoices.reference,
        customers.name,
      ],
      query,
    );

    const rows = this.db
      .select({ attribution: ATTRIBUTION_EXPRESSION, count: count() })
      .from(chainPayments)
      .leftJoin(destinations, eq(chainPayments.destinationId, destinations.id))
      .leftJoin(invoices, eq(destinations.invoiceId, invoices.id))
      .leftJoin(customers, eq(destinations.customerId, customers.id))
      .where(condition)
      .groupBy(ATTRIBUTION_EXPRESSION)
      .all();

    const counts = { all: 0, invoice: 0, customer: 0, unmatched: 0 };
    for (const row of rows) {
      counts.all += row.count;
      if (row.attribution === 'invoice') {
        counts.invoice += row.count;
      } else if (row.attribution === 'customer') {
        counts.customer += row.count;
      } else if (row.attribution === 'unmatched') {
        counts.unmatched += row.count;
      }
    }
    return counts;
  }

  getOverview(): OverviewResult {
    const invoiceRows = this.db
      .select({
        id: invoices.id,
        customerId: invoices.customerId,
        reference: invoices.reference,
        assetContractId: invoices.assetContractId,
        amountMinor: invoices.amountMinor,
        createdAt: invoices.createdAt,
        customerName: customers.name,
      })
      .from(invoices)
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .orderBy(asc(invoices.createdAt), asc(invoices.id))
      .all();

    const paidByInvoice = this.paidByInvoice();
    const balances = this.invoiceBalances(invoiceRows, paidByInvoice);

    let expectedTotal = 0n;
    let collectedTotal = 0n;
    let outstandingTotal = 0n;
    let openInvoices = 0;
    const reconciled: InvoiceListItem[] = [];

    for (const row of invoiceRows) {
      const balance = balances.get(row.id);
      if (!balance) {
        throw new Error('Missing invoice balance');
      }
      expectedTotal += BigInt(row.amountMinor);
      collectedTotal += BigInt(balance.paidAmountMinor);
      outstandingTotal += BigInt(balance.outstandingAmountMinor);
      if (balance.status === 'unpaid' || balance.status === 'partial') {
        openInvoices += 1;
      }
      reconciled.push({ ...row, ...balance });
    }

    const attentionInvoices = reconciled
      .filter((invoice) => invoice.status === 'unpaid' || invoice.status === 'partial')
      .sort((left, right) => {
        const outstanding = compareUnsignedDecimal(
          right.outstandingAmountMinor,
          left.outstandingAmountMinor,
        );
        if (outstanding !== 0) {
          return outstanding;
        }
        if (left.createdAt !== right.createdAt) {
          return left.createdAt < right.createdAt ? -1 : 1;
        }
        return left.id < right.id ? -1 : 1;
      })
      .slice(0, 4);

    const recentPayments = this.db
      .select({
        eventId: chainPayments.eventId,
        contractId: chainPayments.contractId,
        assetContractId: chainPayments.assetContractId,
        muxedId: chainPayments.muxedId,
        destinationId: chainPayments.destinationId,
        invoiceId: destinations.invoiceId,
        customerId: destinations.customerId,
        fromAddress: chainPayments.fromAddress,
        amountMinor: chainPayments.amountMinor,
        txHash: chainPayments.txHash,
        ledger: chainPayments.ledger,
        transactionIndex: chainPayments.transactionIndex,
        operationIndex: chainPayments.operationIndex,
        eventLedgerClosedAt: chainPayments.eventLedgerClosedAt,
        ingestedAt: chainPayments.ingestedAt,
        customerName: customers.name,
        invoiceReference: invoices.reference,
      })
      .from(chainPayments)
      .leftJoin(destinations, eq(chainPayments.destinationId, destinations.id))
      .leftJoin(invoices, eq(destinations.invoiceId, invoices.id))
      .leftJoin(customers, eq(destinations.customerId, customers.id))
      .orderBy(
        desc(chainPayments.ledger),
        desc(chainPayments.transactionIndex),
        desc(chainPayments.operationIndex),
        desc(chainPayments.eventId),
      )
      .limit(5)
      .all();

    const customerCount = this.db.select({ count: count() }).from(customers).get()?.count ?? 0;
    const destinationCount =
      this.db.select({ count: count() }).from(destinations).get()?.count ?? 0;
    const paymentCounts = this.paymentCountsByAttribution(undefined);

    return {
      counts: {
        customers: customerCount,
        invoices: invoiceRows.length,
        destinations: destinationCount,
        payments: paymentCounts.all,
        unmatchedPayments: paymentCounts.unmatched,
        invoiceAttributedPayments: paymentCounts.invoice,
        openInvoices,
      },
      totals: {
        expectedAmountMinor: formatNonNegativeInteger(expectedTotal),
        collectedAmountMinor: formatNonNegativeInteger(collectedTotal),
        outstandingAmountMinor: formatNonNegativeInteger(outstandingTotal),
      },
      recentPayments,
      attentionInvoices,
    };
  }

  listCustomers(query: CustomerListQuery = {}): CustomersPageResult {
    const { limit, offset } = this.pageOptions(query);
    const condition = searchCondition([customers.name, customers.externalRef], query.q);

    const rows = this.db
      .select({
        id: customers.id,
        name: customers.name,
        externalRef: customers.externalRef,
        createdAt: customers.createdAt,
      })
      .from(customers)
      .where(condition)
      .orderBy(desc(customers.createdAt), desc(customers.id))
      .limit(limit)
      .offset(offset)
      .all();

    const receivedByCustomer = this.receivedByCustomer();
    const { invoiceCounts, outstandingByCustomer } = this.customerInvoiceStats();

    let totalReceived = 0n;
    let totalOutstanding = 0n;
    let total: number;
    if (query.q === undefined) {
      total = this.db.select({ count: count() }).from(customers).get()?.count ?? 0;
      for (const value of receivedByCustomer.values()) {
        totalReceived += BigInt(value);
      }
      for (const value of outstandingByCustomer.values()) {
        totalOutstanding += value;
      }
    } else {
      const matchedIds = this.db
        .select({ id: customers.id })
        .from(customers)
        .where(condition)
        .all();
      total = matchedIds.length;
      for (const row of matchedIds) {
        const received = receivedByCustomer.get(row.id);
        if (received !== undefined) {
          totalReceived += BigInt(received);
        }
        totalOutstanding += outstandingByCustomer.get(row.id) ?? 0n;
      }
    }

    const items: CustomerListItem[] = rows.map((row) => ({
      ...row,
      invoiceCount: invoiceCounts.get(row.id) ?? 0,
      receivedAmountMinor: receivedByCustomer.get(row.id) ?? '0',
      outstandingAmountMinor: formatNonNegativeInteger(outstandingByCustomer.get(row.id) ?? 0n),
    }));

    return {
      items,
      total,
      limit,
      offset,
      totals: {
        receivedAmountMinor: formatNonNegativeInteger(totalReceived),
        outstandingAmountMinor: formatNonNegativeInteger(totalOutstanding),
      },
    };
  }

  listInvoices(query: InvoiceListQuery = {}): InvoicesPageResult {
    const { limit, offset } = this.pageOptions(query);
    const condition = searchCondition([invoices.reference, customers.name], query.q);

    const rows = this.db
      .select({
        id: invoices.id,
        customerId: invoices.customerId,
        reference: invoices.reference,
        assetContractId: invoices.assetContractId,
        amountMinor: invoices.amountMinor,
        createdAt: invoices.createdAt,
        customerName: customers.name,
      })
      .from(invoices)
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .where(condition)
      .orderBy(desc(invoices.createdAt), desc(invoices.id))
      .all();

    const paidByInvoice = this.paidByInvoice();
    const balances = this.invoiceBalances(rows, paidByInvoice);
    const counts: Record<InvoiceStatus | 'all', number> = {
      all: rows.length,
      unpaid: 0,
      partial: 0,
      paid: 0,
      overpaid: 0,
    };

    let expected = 0n;
    let received = 0n;
    let outstanding = 0n;
    const filtered: InvoiceListItem[] = [];

    for (const row of rows) {
      const balance = balances.get(row.id);
      if (!balance) {
        throw new Error('Missing invoice balance');
      }
      counts[balance.status] += 1;
      if (query.status !== undefined && balance.status !== query.status) {
        continue;
      }
      expected += BigInt(row.amountMinor);
      received += BigInt(balance.paidAmountMinor);
      outstanding += BigInt(balance.outstandingAmountMinor);
      filtered.push({ ...row, ...balance });
    }

    const items = filtered.slice(offset, offset + limit);

    return {
      items,
      total: filtered.length,
      limit,
      offset,
      counts,
      totals: {
        expectedAmountMinor: formatNonNegativeInteger(expected),
        receivedAmountMinor: formatNonNegativeInteger(received),
        outstandingAmountMinor: formatNonNegativeInteger(outstanding),
      },
    };
  }

  listDestinations(query: DestinationListQuery = {}): DestinationsPageResult {
    const { limit, offset } = this.pageOptions(query);
    const condition = searchCondition(
      [destinations.address, destinations.muxedId, customers.name, invoices.reference],
      query.q,
    );

    const items = this.db
      .select({
        id: destinations.id,
        address: destinations.address,
        contractId: destinations.contractId,
        muxedId: destinations.muxedId,
        customerId: destinations.customerId,
        invoiceId: destinations.invoiceId,
        createdAt: destinations.createdAt,
        customerName: customers.name,
        invoiceReference: invoices.reference,
      })
      .from(destinations)
      .innerJoin(customers, eq(destinations.customerId, customers.id))
      .leftJoin(invoices, eq(destinations.invoiceId, invoices.id))
      .where(condition)
      .orderBy(desc(destinations.createdAt), desc(destinations.id))
      .limit(limit)
      .offset(offset)
      .all();

    const invoiceLinked =
      this.db
        .select({ count: count() })
        .from(destinations)
        .innerJoin(customers, eq(destinations.customerId, customers.id))
        .leftJoin(invoices, eq(destinations.invoiceId, invoices.id))
        .where(and(condition, isNotNull(destinations.invoiceId)))
        .get()?.count ?? 0;
    const customerOnly =
      this.db
        .select({ count: count() })
        .from(destinations)
        .innerJoin(customers, eq(destinations.customerId, customers.id))
        .leftJoin(invoices, eq(destinations.invoiceId, invoices.id))
        .where(and(condition, isNull(destinations.invoiceId)))
        .get()?.count ?? 0;

    return {
      items,
      total: invoiceLinked + customerOnly,
      limit,
      offset,
      counts: { invoiceLinked, customerOnly },
    };
  }

  listPayments(query: PaymentListQuery = {}): PaymentsPageResult {
    const { limit, offset } = this.pageOptions(query);
    const search = searchCondition(
      [
        chainPayments.txHash,
        chainPayments.fromAddress,
        chainPayments.eventId,
        chainPayments.muxedId,
        invoices.reference,
        customers.name,
      ],
      query.q,
    );

    const conditions: SQL[] = [];
    if (search !== undefined) {
      conditions.push(search);
    }
    if (query.attribution === 'unmatched') {
      conditions.push(isNull(chainPayments.destinationId));
    } else if (query.attribution === 'invoice') {
      conditions.push(isNotNull(chainPayments.destinationId));
      conditions.push(isNotNull(destinations.invoiceId));
    } else if (query.attribution === 'customer') {
      conditions.push(isNotNull(chainPayments.destinationId));
      conditions.push(isNull(destinations.invoiceId));
    }
    const filteredWhere = and(...conditions);

    const items = this.db
      .select({
        eventId: chainPayments.eventId,
        contractId: chainPayments.contractId,
        assetContractId: chainPayments.assetContractId,
        muxedId: chainPayments.muxedId,
        destinationId: chainPayments.destinationId,
        invoiceId: destinations.invoiceId,
        customerId: destinations.customerId,
        fromAddress: chainPayments.fromAddress,
        amountMinor: chainPayments.amountMinor,
        txHash: chainPayments.txHash,
        ledger: chainPayments.ledger,
        transactionIndex: chainPayments.transactionIndex,
        operationIndex: chainPayments.operationIndex,
        eventLedgerClosedAt: chainPayments.eventLedgerClosedAt,
        ingestedAt: chainPayments.ingestedAt,
        customerName: customers.name,
        invoiceReference: invoices.reference,
      })
      .from(chainPayments)
      .leftJoin(destinations, eq(chainPayments.destinationId, destinations.id))
      .leftJoin(invoices, eq(destinations.invoiceId, invoices.id))
      .leftJoin(customers, eq(destinations.customerId, customers.id))
      .where(filteredWhere)
      .orderBy(
        desc(chainPayments.ledger),
        desc(chainPayments.transactionIndex),
        desc(chainPayments.operationIndex),
        desc(chainPayments.eventId),
      )
      .limit(limit)
      .offset(offset)
      .all();

    const aggregate = this.db
      .select({
        count: count(),
        amountMinor: sumAggregate(chainPayments.amountMinor),
      })
      .from(chainPayments)
      .leftJoin(destinations, eq(chainPayments.destinationId, destinations.id))
      .leftJoin(invoices, eq(destinations.invoiceId, invoices.id))
      .leftJoin(customers, eq(destinations.customerId, customers.id))
      .where(filteredWhere)
      .get();

    return {
      items,
      total: aggregate?.count ?? 0,
      limit,
      offset,
      counts: this.paymentCountsByAttribution(query.q),
      filteredAmountMinor: aggregate?.amountMinor ?? '0',
    };
  }
}
