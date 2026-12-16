import { calculateInvoiceBalance, type InvoiceStatus } from '@muxledger/domain';
import { asc, eq } from 'drizzle-orm';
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

  listInvoices(): ReconciledInvoice[] {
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
      .orderBy(asc(invoices.createdAt), asc(invoices.id))
      .all();

    return rows.map((invoice) => this.withBalance(invoice));
  }

  listPayments(): PaymentRecord[] {
    return this.db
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
      .orderBy(
        asc(chainPayments.ledger),
        asc(chainPayments.transactionIndex),
        asc(chainPayments.operationIndex),
        asc(chainPayments.eventId),
      )
      .all();
  }
}
