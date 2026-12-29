import { formatNonNegativeInteger, type InvoiceStatus } from '@muxledger/domain';
import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from 'drizzle-orm';

import type { DatabaseClient, DrizzleDatabase } from '../../db/client.js';
import { chainPayments, customers, destinations, invoices, refunds } from '../../db/schema.js';
import { AppError } from '../../lib/errors.js';
import type { CustomerRecord } from '../customers/service.js';
import type { DestinationRecord } from '../destinations/service.js';
import { isRefundOfPayment } from '../reconciliation/net-received.js';
import type { PaymentRecord, ReconciledInvoice } from '../reconciliation/service.js';
import {
  ATTRIBUTIONS,
  attributionExpression,
  BalanceReader,
  INVOICE_STATUSES,
  paymentTotals,
  sumInvoices,
  type Attribution,
  type Balances,
  type ByAsset,
  type CustomerBalance,
  type InvoiceBalance,
  type InvoiceTotals,
  type PaymentTotals,
} from './balances.js';

export const DEFAULT_PAGE_LIMIT = 25;
export const MAX_PAGE_LIMIT = 100;
/** An export is one response built in memory, so it has to end somewhere. */
export const MAX_EXPORT_ROWS = 10_000;

const ATTENTION_INVOICES = 4;
const RECENT_PAYMENTS = 5;

type Reader = Pick<DrizzleDatabase, 'select' | 'get'>;

/** For names and references, which people type in any language. */
function contains(column: SQLWrapper, query: string): SQL {
  return sql`muxledger_contains(${column}, ${query}) = 1`;
}

/** For hashes, addresses and numbers. `LIKE` ignores the case of ASCII letters only. */
function containsAscii(column: SQLWrapper, query: string): SQL {
  const pattern = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
  return sql`${column} LIKE ${pattern} ESCAPE '\\'`;
}

function byOutstanding(left: InvoiceBalance, right: InvoiceBalance): number {
  const difference = BigInt(right.outstandingAmountMinor) - BigInt(left.outstandingAmountMinor);
  return difference === 0n ? 0 : difference > 0n ? 1 : -1;
}

export interface PageOptions {
  readonly limit?: number | undefined;
  readonly offset?: number | undefined;
}

export interface CustomerListQuery extends PageOptions {
  readonly q?: string | undefined;
}

export interface InvoiceListQuery extends PageOptions {
  readonly q?: string | undefined;
  readonly customerId?: string | undefined;
  readonly status?: InvoiceStatus | undefined;
}

export interface DestinationListQuery extends PageOptions {
  readonly q?: string | undefined;
  readonly customerId?: string | undefined;
}

export interface PaymentListQuery extends PageOptions {
  readonly q?: string | undefined;
  readonly customerId?: string | undefined;
  readonly attribution?: Attribution | undefined;
}

/** What a customer paid and owes in one asset. */
export interface CustomerAmounts {
  readonly assetContractId: string;
  readonly receivedAmountMinor: string;
  readonly outstandingAmountMinor: string;
}

/** What invoices in one asset ask for and have received. */
export interface InvoiceAmounts extends CustomerAmounts {
  readonly expectedAmountMinor: string;
}

/**
 * Amounts outside `byAsset` count the main asset alone. `byAsset` lists every
 * asset with something to show, and always the main one, which comes first.
 */
export interface CustomerListItem extends CustomerRecord {
  readonly invoiceCount: number;
  readonly receivedAmountMinor: string;
  readonly outstandingAmountMinor: string;
  readonly byAsset: readonly CustomerAmounts[];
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
  readonly byAsset: readonly CustomerAmounts[];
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
  readonly byAsset: readonly InvoiceAmounts[];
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

export interface PaymentListItem extends Omit<PaymentRecord, 'paymentRef'> {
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
  readonly byAsset: readonly { readonly assetContractId: string; readonly amountMinor: string }[];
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
  readonly byAsset: readonly InvoiceAmounts[];
  readonly recentPayments: PaymentListItem[];
  readonly attentionInvoices: InvoiceListItem[];
}

/**
 * Read-model queries for the operator console: exact bigint aggregation,
 * server-side search and pagination. Each view runs in one transaction so a page
 * never mixes rows from before and after a worker write.
 */
export class OperatorViewService {
  private readonly db: DrizzleDatabase;
  private readonly mainAsset: string;
  private readonly balances = new BalanceReader();

  constructor(deps: { readonly database: DatabaseClient; readonly mainAssetContractId: string }) {
    this.db = deps.database.db;
    this.mainAsset = deps.mainAssetContractId;
  }

  /** The main asset first, then the others in a fixed order. */
  private perAsset<T, R>(
    amounts: ByAsset<T>,
    describe: (assetContractId: string, amount: T | undefined) => R,
  ): readonly [main: R, ...more: R[]] {
    const others = [...amounts.keys()].filter((asset) => asset !== this.mainAsset).sort();
    return [
      describe(this.mainAsset, amounts.get(this.mainAsset)),
      ...others.map((asset) => describe(asset, amounts.get(asset))),
    ];
  }

  private invoiceAmounts(
    totals: Balances['invoiceTotals'],
    statuses: readonly InvoiceStatus[] = INVOICE_STATUSES,
  ): readonly [main: InvoiceAmounts, ...more: InvoiceAmounts[]] {
    return this.perAsset(totals, (assetContractId, total) => {
      const add = (amount: (row: InvoiceTotals) => bigint) =>
        sum(total === undefined ? [] : statuses.map((status) => amount(total[status])));
      return {
        assetContractId,
        expectedAmountMinor: add(({ expected }) => expected),
        receivedAmountMinor: add(({ received }) => received),
        outstandingAmountMinor: add(({ outstanding }) => outstanding),
      };
    });
  }

  private customerAmounts(
    balances: ByAsset<CustomerBalance>,
  ): readonly [main: CustomerAmounts, ...more: CustomerAmounts[]] {
    return this.perAsset(balances, (assetContractId, balance) => ({
      assetContractId,
      receivedAmountMinor: sum([balance?.received ?? 0n]),
      outstandingAmountMinor: sum([balance?.outstanding ?? 0n]),
    }));
  }

  private withCustomerBalance(customer: CustomerRecord, balances: Balances): CustomerListItem {
    const byAsset = this.customerAmounts(balances.customers.get(customer.id) ?? new Map());
    return {
      ...customer,
      invoiceCount: balances.invoiceCounts.get(customer.id) ?? 0,
      receivedAmountMinor: byAsset[0].receivedAmountMinor,
      outstandingAmountMinor: byAsset[0].outstandingAmountMinor,
      byAsset,
    };
  }

  getOverview(): OverviewResult {
    return this.db.transaction((db) => {
      const balances = this.balances.read(db);
      const byAsset = this.invoiceAmounts(balances.invoiceTotals);
      const [main] = byAsset;
      const payments = countPayments(balances.payments);

      // The list is newest first and the sort is stable, so reversing it puts
      // the oldest of equal invoices first.
      const attention = balances.invoices
        .filter(({ status }) => status === 'unpaid' || status === 'partial')
        .reverse()
        .sort(byOutstanding)
        .slice(0, ATTENTION_INVOICES);

      return {
        counts: {
          customers: db.select({ count: count() }).from(customers).get()?.count ?? 0,
          invoices: balances.invoices.length,
          destinations: db.select({ count: count() }).from(destinations).get()?.count ?? 0,
          payments: payments.all,
          unmatchedPayments: payments.unmatched,
          invoiceAttributedPayments: payments.invoice,
          openInvoices:
            countInvoices(balances.invoiceTotals, 'unpaid') +
            countInvoices(balances.invoiceTotals, 'partial'),
        },
        totals: {
          expectedAmountMinor: main.expectedAmountMinor,
          collectedAmountMinor: main.receivedAmountMinor,
          outstandingAmountMinor: main.outstandingAmountMinor,
        },
        byAsset,
        recentPayments: selectPayments(db, undefined, RECENT_PAYMENTS, 0),
        attentionInvoices: withInvoiceDetails(db, attention),
      };
    });
  }

  getCustomer(id: string): CustomerListItem {
    return this.db.transaction((db) => {
      const customer = db.select().from(customers).where(eq(customers.id, id)).get();
      if (!customer) {
        throw new AppError('customer_not_found', 'Customer not found', 404);
      }
      return this.withCustomerBalance(customer, this.balances.read(db));
    });
  }

  listCustomers({
    q,
    limit = DEFAULT_PAGE_LIMIT,
    offset = 0,
  }: CustomerListQuery = {}): CustomersPageResult {
    return this.db.transaction((db) => {
      const balances = this.balances.read(db);
      const condition =
        q === undefined
          ? undefined
          : or(contains(customers.name, q), contains(customers.externalRef, q));

      const items = db
        .select()
        .from(customers)
        .where(condition)
        .orderBy(desc(customers.createdAt), desc(customers.id))
        .limit(limit)
        .offset(offset)
        .all()
        .map((customer) => this.withCustomerBalance(customer, balances));

      const matched =
        condition === undefined
          ? [...balances.customers.values()]
          : db
              .select({ id: customers.id })
              .from(customers)
              .where(condition)
              .all()
              .flatMap(({ id }) => balances.customers.get(id) ?? []);
      const byAsset = this.customerAmounts(sumCustomers(matched));

      return {
        items,
        total: db.select({ count: count() }).from(customers).where(condition).get()?.count ?? 0,
        limit,
        offset,
        totals: {
          receivedAmountMinor: byAsset[0].receivedAmountMinor,
          outstandingAmountMinor: byAsset[0].outstandingAmountMinor,
        },
        byAsset,
      };
    });
  }

  listInvoices({
    q,
    customerId,
    status,
    limit = DEFAULT_PAGE_LIMIT,
    offset = 0,
  }: InvoiceListQuery = {}): InvoicesPageResult {
    return this.db.transaction((db) => {
      const balances = this.balances.read(db);
      let matched = balances.invoices;
      let totals = balances.invoiceTotals;
      if (q !== undefined || customerId !== undefined) {
        const ids = new Set(
          db
            .select({ id: invoices.id })
            .from(invoices)
            .where(
              and(
                customerId === undefined ? undefined : eq(invoices.customerId, customerId),
                q === undefined
                  ? undefined
                  : or(
                      contains(invoices.reference, q),
                      inArray(invoices.customerId, customersNamed(db, q)),
                    ),
              ),
            )
            .all()
            .map(({ id }) => id),
        );
        matched = matched.filter(({ id }) => ids.has(id));
        totals = sumInvoices(matched);
      }

      const listed =
        status === undefined ? matched : matched.filter((row) => row.status === status);
      const byAsset = this.invoiceAmounts(totals, status === undefined ? undefined : [status]);
      const [main] = byAsset;

      return {
        items: withInvoiceDetails(db, listed.slice(offset, offset + limit)),
        total: listed.length,
        limit,
        offset,
        counts: {
          all: matched.length,
          unpaid: countInvoices(totals, 'unpaid'),
          partial: countInvoices(totals, 'partial'),
          paid: countInvoices(totals, 'paid'),
          overpaid: countInvoices(totals, 'overpaid'),
        },
        totals: {
          expectedAmountMinor: main.expectedAmountMinor,
          receivedAmountMinor: main.receivedAmountMinor,
          outstandingAmountMinor: main.outstandingAmountMinor,
        },
        byAsset,
      };
    });
  }

  listDestinations({
    q,
    customerId,
    limit = DEFAULT_PAGE_LIMIT,
    offset = 0,
  }: DestinationListQuery = {}): DestinationsPageResult {
    return this.db.transaction((db) => {
      const condition = and(
        customerId === undefined ? undefined : eq(destinations.customerId, customerId),
        q === undefined
          ? undefined
          : or(
              containsAscii(destinations.address, q),
              containsAscii(destinations.muxedId, q),
              ownedBy(db, q),
            ),
      );

      const items = db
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

      const { total, invoiceLinked } = db
        .select({ total: count(), invoiceLinked: count(destinations.invoiceId) })
        .from(destinations)
        .where(condition)
        .get() ?? { total: 0, invoiceLinked: 0 };

      return {
        items,
        total,
        limit,
        offset,
        counts: { invoiceLinked, customerOnly: total - invoiceLinked },
      };
    });
  }

  listPayments({
    q,
    customerId,
    attribution,
    limit = DEFAULT_PAGE_LIMIT,
    offset = 0,
  }: PaymentListQuery = {}): PaymentsPageResult {
    return this.db.transaction((db) => {
      const matching = and(
        customerId === undefined ? undefined : eq(destinations.customerId, customerId),
        q === undefined
          ? undefined
          : or(
              containsAscii(chainPayments.txHash, q),
              containsAscii(chainPayments.fromAddress, q),
              containsAscii(chainPayments.eventId, q),
              containsAscii(chainPayments.muxedId, q),
              inArray(
                chainPayments.destinationId,
                db.select({ id: destinations.id }).from(destinations).where(ownedBy(db, q)),
              ),
            ),
      );
      const totals =
        matching === undefined
          ? this.balances.read(db).payments
          : paymentTotals(
              db
                .select({
                  assetContractId: chainPayments.assetContractId,
                  attribution: attributionExpression,
                  count: count(),
                  amountMinor: sql<string>`muxledger_sum_amounts(${chainPayments.amountMinor})`,
                })
                .from(chainPayments)
                .leftJoin(destinations, eq(chainPayments.destinationId, destinations.id))
                .where(matching)
                .groupBy(chainPayments.assetContractId, attributionExpression)
                .all(),
            );
      const counts = countPayments(totals);
      const listed = attribution === undefined ? ATTRIBUTIONS : [attribution];
      const byAsset = this.perAsset(totals, (assetContractId, total) => ({
        assetContractId,
        amountMinor: sum(total === undefined ? [] : listed.map((a) => total[a].amount)),
      }));

      return {
        items: selectPayments(db, and(matching, attributedTo(attribution)), limit, offset),
        total: counts[attribution ?? 'all'],
        limit,
        offset,
        counts,
        filteredAmountMinor: byAsset[0].amountMinor,
        byAsset,
      };
    });
  }
}

function sum(amounts: readonly bigint[]): string {
  return formatNonNegativeInteger(amounts.reduce((total, amount) => total + amount, 0n));
}

function countInvoices(totals: Balances['invoiceTotals'], status: InvoiceStatus): number {
  return [...totals.values()].reduce((count, total) => count + total[status].count, 0);
}

function countPayments(
  totals: ByAsset<Readonly<Record<Attribution, PaymentTotals>>>,
): Record<Attribution | 'all', number> {
  const counts = { all: 0, invoice: 0, customer: 0, unmatched: 0 };
  for (const total of totals.values()) {
    for (const attribution of ATTRIBUTIONS) {
      counts[attribution] += total[attribution].count;
      counts.all += total[attribution].count;
    }
  }
  return counts;
}

function sumCustomers(rows: Iterable<ByAsset<CustomerBalance>>): ByAsset<CustomerBalance> {
  const totals = new Map<string, CustomerBalance>();
  for (const row of rows) {
    for (const [asset, { received, outstanding }] of row) {
      const total = totals.get(asset) ?? { received: 0n, outstanding: 0n };
      total.received += received;
      total.outstanding += outstanding;
      totals.set(asset, total);
    }
  }
  return totals;
}

function customersNamed(db: Reader, q: string) {
  return db.select({ id: customers.id }).from(customers).where(contains(customers.name, q));
}

/** Addresses of a customer or an invoice that the search names. */
function ownedBy(db: Reader, q: string): SQL | undefined {
  return or(
    inArray(destinations.customerId, customersNamed(db, q)),
    inArray(
      destinations.invoiceId,
      db.select({ id: invoices.id }).from(invoices).where(contains(invoices.reference, q)),
    ),
  );
}

function attributedTo(attribution: Attribution | undefined): SQL | undefined {
  switch (attribution) {
    case 'unmatched':
      return isNull(chainPayments.destinationId);
    case 'invoice':
      return isNotNull(destinations.invoiceId);
    case 'customer':
      return and(isNotNull(chainPayments.destinationId), isNull(destinations.invoiceId));
    default:
      return undefined;
  }
}

/** Adds what a list shows of each invoice, for the few rows on the page. */
function withInvoiceDetails(db: Reader, rows: readonly InvoiceBalance[]): InvoiceListItem[] {
  const details = new Map(
    db
      .select({
        id: invoices.id,
        reference: invoices.reference,
        assetContractId: invoices.assetContractId,
        createdAt: invoices.createdAt,
        customerName: customers.name,
      })
      .from(invoices)
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .where(
        inArray(
          invoices.id,
          rows.map(({ id }) => id),
        ),
      )
      .all()
      .map((row) => [row.id, row]),
  );
  return rows.map((row) => {
    const detail = details.get(row.id);
    if (!detail) {
      throw new Error('Missing invoice');
    }
    return { ...row, ...detail };
  });
}

function selectPayments(
  db: Reader,
  condition: SQL | undefined,
  limit: number,
  offset: number,
): PaymentListItem[] {
  return db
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
      refundedAmountMinor: refunds.amountMinor,
    })
    .from(chainPayments)
    .leftJoin(refunds, isRefundOfPayment)
    .leftJoin(destinations, eq(chainPayments.destinationId, destinations.id))
    .leftJoin(invoices, eq(destinations.invoiceId, invoices.id))
    .leftJoin(customers, eq(destinations.customerId, customers.id))
    .where(condition)
    .orderBy(
      desc(chainPayments.ledger),
      desc(chainPayments.transactionIndex),
      desc(chainPayments.operationIndex),
      desc(chainPayments.eventId),
    )
    .limit(limit)
    .offset(offset)
    .all();
}
