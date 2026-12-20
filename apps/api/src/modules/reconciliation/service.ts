import { calculateInvoiceBalance, type InvoiceStatus } from '@muxledger/domain';
import { and, asc, eq, isNotNull, isNull, type SQL } from 'drizzle-orm';
import { z } from 'zod';

import type { DatabaseClient, DrizzleDatabase } from '../../db/client.js';
import { chainPayments, destinations, invoices } from '../../db/schema.js';
import { AppError } from '../../lib/errors.js';
import { parseInput } from '../../lib/validation.js';

export interface ReconciledInvoice {
  readonly id: string;
  readonly customerId: string;
  readonly reference: string;
  readonly assetContractId: string;
  readonly amountMinor: string;
  readonly paidAmountMinor: string;
  readonly outstandingAmountMinor: string;
  readonly status: InvoiceStatus;
  readonly createdAt: string;
}

export interface PaymentRecord {
  readonly eventId: string;
  readonly contractId: string;
  readonly assetContractId: string;
  readonly muxedId: string;
  readonly destinationId: string | null;
  readonly invoiceId: string | null;
  readonly customerId: string | null;
  readonly fromAddress: string;
  readonly amountMinor: string;
  readonly txHash: string;
  readonly ledger: number;
  readonly transactionIndex: number;
  readonly operationIndex: number;
  readonly eventLedgerClosedAt: string;
  readonly ingestedAt: string;
}

export interface PaymentListQuery {
  readonly invoiceId?: string | undefined;
  readonly customerId?: string | undefined;
  readonly destinationId?: string | undefined;
  readonly unmatched?: boolean | undefined;
  readonly limit?: number | undefined;
  readonly offset?: number | undefined;
}

type InvoiceRow = Omit<ReconciledInvoice, 'paidAmountMinor' | 'outstandingAmountMinor' | 'status'>;

export class ReconciliationService {
  private readonly db: DrizzleDatabase;

  constructor({ database }: { readonly database: DatabaseClient }) {
    this.db = database.db;
  }

  private withBalance(invoice: InvoiceRow): ReconciledInvoice {
    const paidRows = this.db
      .select({ amountMinor: chainPayments.amountMinor })
      .from(chainPayments)
      .innerJoin(destinations, eq(chainPayments.destinationId, destinations.id))
      .where(eq(destinations.invoiceId, invoice.id))
      .all();

    const balance = calculateInvoiceBalance(
      invoice.amountMinor,
      paidRows.map((row) => row.amountMinor),
    );

    return {
      ...invoice,
      ...balance,
    };
  }

  getInvoice(id: unknown): ReconciledInvoice {
    const invoiceId = parseInput(z.uuid(), id);
    const invoice = this.db
      .select({
        id: invoices.id,
        customerId: invoices.customerId,
        reference: invoices.reference,
        assetContractId: invoices.assetContractId,
        amountMinor: invoices.amountMinor,
        createdAt: invoices.createdAt,
      })
      .from(invoices)
      .where(eq(invoices.id, invoiceId))
      .get();

    if (!invoice) {
      throw new AppError('invoice_not_found', 'Invoice not found', 404);
    }

    return this.withBalance(invoice);
  }

  listInvoices(query: { readonly customerId?: string | undefined } = {}): ReconciledInvoice[] {
    const rows = this.db
      .select({
        id: invoices.id,
        customerId: invoices.customerId,
        reference: invoices.reference,
        assetContractId: invoices.assetContractId,
        amountMinor: invoices.amountMinor,
        createdAt: invoices.createdAt,
      })
      .from(invoices)
      .where(query.customerId === undefined ? undefined : eq(invoices.customerId, query.customerId))
      .orderBy(asc(invoices.createdAt), asc(invoices.id))
      .all();

    // Load every attributed amount once instead of querying per invoice. The
    // exact bigint aggregation happens in the domain; SQL never sums amounts.
    const paidRows = this.db
      .select({
        invoiceId: destinations.invoiceId,
        amountMinor: chainPayments.amountMinor,
      })
      .from(chainPayments)
      .innerJoin(destinations, eq(chainPayments.destinationId, destinations.id))
      .where(isNotNull(destinations.invoiceId))
      .all();

    const paidByInvoice = new Map<string, string[]>();
    for (const row of paidRows) {
      if (row.invoiceId === null) {
        continue;
      }
      const amounts = paidByInvoice.get(row.invoiceId);
      if (amounts) {
        amounts.push(row.amountMinor);
      } else {
        paidByInvoice.set(row.invoiceId, [row.amountMinor]);
      }
    }

    return rows.map((invoice) => ({
      ...invoice,
      ...calculateInvoiceBalance(invoice.amountMinor, paidByInvoice.get(invoice.id) ?? []),
    }));
  }

  listPayments(query: PaymentListQuery = {}): PaymentRecord[] {
    const conditions: SQL[] = [];
    if (query.invoiceId !== undefined) {
      conditions.push(eq(destinations.invoiceId, query.invoiceId));
    }
    if (query.customerId !== undefined) {
      conditions.push(eq(destinations.customerId, query.customerId));
    }
    if (query.destinationId !== undefined) {
      conditions.push(eq(chainPayments.destinationId, query.destinationId));
    }
    if (query.unmatched === true) {
      conditions.push(isNull(chainPayments.destinationId));
    }
    if (query.unmatched === false) {
      conditions.push(isNotNull(chainPayments.destinationId));
    }

    const buildQuery = () =>
      this.db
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
        })
        .from(chainPayments)
        .leftJoin(destinations, eq(chainPayments.destinationId, destinations.id))
        .where(and(...conditions))
        .orderBy(
          asc(chainPayments.ledger),
          asc(chainPayments.transactionIndex),
          asc(chainPayments.operationIndex),
          asc(chainPayments.eventId),
        );

    if (query.limit === undefined) {
      return buildQuery().all();
    }
    if (query.offset === undefined) {
      return buildQuery().limit(query.limit).all();
    }
    return buildQuery().limit(query.limit).offset(query.offset).all();
  }
}
