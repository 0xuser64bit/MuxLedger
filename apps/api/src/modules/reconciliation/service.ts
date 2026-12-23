import { calculateInvoiceBalanceFromPaidTotal, type InvoiceStatus } from '@muxledger/domain';
import { and, asc, eq, isNotNull, isNull, type SQL } from 'drizzle-orm';
import { z } from 'zod';

import type { DatabaseClient, DrizzleDatabase } from '../../db/client.js';
import { chainPayments, destinations, invoices, refunds } from '../../db/schema.js';
import { AppError } from '../../lib/errors.js';
import { parseInput } from '../../lib/validation.js';
import { netReceivedByInvoice } from './net-received.js';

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
  /** How the treasury contract names this payment when refunding it. */
  readonly paymentRef: string | null;
  readonly refundedAmountMinor: string | null;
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
    const balance = calculateInvoiceBalanceFromPaidTotal(
      invoice.amountMinor,
      netReceivedByInvoice(this.db, { invoiceId: invoice.id }).get(invoice.id) ?? '0',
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
    return this.db.transaction((db) => {
      const received = netReceivedByInvoice(db, { customerId: query.customerId });
      return db
        .select({
          id: invoices.id,
          customerId: invoices.customerId,
          reference: invoices.reference,
          assetContractId: invoices.assetContractId,
          amountMinor: invoices.amountMinor,
          createdAt: invoices.createdAt,
        })
        .from(invoices)
        .where(
          query.customerId === undefined ? undefined : eq(invoices.customerId, query.customerId),
        )
        .orderBy(asc(invoices.createdAt), asc(invoices.id))
        .all()
        .map((invoice) => ({
          ...invoice,
          ...calculateInvoiceBalanceFromPaidTotal(
            invoice.amountMinor,
            received.get(invoice.id) ?? '0',
          ),
        }));
    });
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
          paymentRef: chainPayments.paymentRef,
          refundedAmountMinor: refunds.amountMinor,
        })
        .from(chainPayments)
        .leftJoin(destinations, eq(chainPayments.destinationId, destinations.id))
        .leftJoin(
          refunds,
          and(
            eq(refunds.paymentRef, chainPayments.paymentRef),
            eq(refunds.contractId, chainPayments.contractId),
          ),
        )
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
