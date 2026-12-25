import { asc, eq } from 'drizzle-orm';

import type { DatabaseClient } from '../../db/client.js';
import { destinations } from '../../db/schema.js';
import { AppError } from '../../lib/errors.js';
import type { ReconciledInvoice, ReconciliationService } from '../reconciliation/service.js';

export interface CheckoutPayment {
  readonly txHash: string;
  readonly fromAddress: string;
  readonly amountMinor: string;
  readonly refundedAmountMinor: string | null;
  readonly ledger: number;
  readonly eventLedgerClosedAt: string;
}

export interface Checkout extends Pick<
  ReconciledInvoice,
  | 'id'
  | 'reference'
  | 'assetContractId'
  | 'amountMinor'
  | 'paidAmountMinor'
  | 'outstandingAmountMinor'
  | 'status'
> {
  readonly address: string;
  readonly payments: readonly CheckoutPayment[];
}

/**
 * What a payer may see. The invoice ID in a checkout link is the only
 * credential, so the customer's name and internal records are left out.
 */
export class CheckoutService {
  private readonly database: DatabaseClient;
  private readonly reconciliation: ReconciliationService;

  constructor(deps: { database: DatabaseClient; reconciliation: ReconciliationService }) {
    this.database = deps.database;
    this.reconciliation = deps.reconciliation;
  }

  /** One transaction, so the total and the payments listed under it agree. */
  get(id: unknown): Checkout {
    return this.database.db.transaction(() => this.read(id));
  }

  private read(id: unknown): Checkout {
    const invoice = this.reconciliation.getInvoice(id);
    const destination = this.database.db
      .select({ address: destinations.address })
      .from(destinations)
      .where(eq(destinations.invoiceId, invoice.id))
      .orderBy(asc(destinations.createdAt), asc(destinations.id))
      .get();
    if (!destination) {
      throw new AppError('checkout_unavailable', 'Invoice has no payment address', 404);
    }

    return {
      id: invoice.id,
      reference: invoice.reference,
      assetContractId: invoice.assetContractId,
      amountMinor: invoice.amountMinor,
      paidAmountMinor: invoice.paidAmountMinor,
      outstandingAmountMinor: invoice.outstandingAmountMinor,
      status: invoice.status,
      address: destination.address,
      payments: this.reconciliation.listPayments({ invoiceId: invoice.id }).map((payment) => ({
        txHash: payment.txHash,
        fromAddress: payment.fromAddress,
        amountMinor: payment.amountMinor,
        refundedAmountMinor: payment.refundedAmountMinor,
        ledger: payment.ledger,
        eventLedgerClosedAt: payment.eventLedgerClosedAt,
      })),
    };
  }
}
