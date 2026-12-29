import type { NextRequest } from 'next/server';

import { formatPlainAmount } from '../../../../lib/amount';
import { paymentAttribution } from '../../../../lib/console';
import { parsePaymentFilters } from '../../../../lib/list-filters';
import { loadConsoleContext, safePageError } from '../../../../lib/server/console';
import { csvFailure, csvResponse } from '../../../../lib/server/csv';

export const dynamic = 'force-dynamic';

const OWNERS = { invoice: 'Invoice', customer: 'Customer', unmatched: 'No owner' } as const;

export async function GET(request: NextRequest): Promise<Response> {
  const { api, assets } = await loadConsoleContext();
  const filters = parsePaymentFilters(Object.fromEntries(request.nextUrl.searchParams));
  try {
    const { items, total } = await api.exportPayments(filters);
    // No muxed IDs: they have up to 20 digits, and a spreadsheet rounds them after 15.
    return csvResponse({
      name: 'payments',
      total,
      header: [
        'Closed at (UTC)',
        'Amount',
        'Refunded',
        'Asset',
        'Owner',
        'Customer',
        'Invoice',
        'From',
        'Ledger',
        'Transaction',
        'Event',
      ],
      rows: items.map((payment) => {
        const asset = assets.of(payment.assetContractId);
        return [
          payment.eventLedgerClosedAt,
          formatPlainAmount(payment.amountMinor, asset),
          formatPlainAmount(payment.refundedAmountMinor ?? '0', asset),
          asset?.code ?? 'base units',
          OWNERS[paymentAttribution(payment)],
          payment.customerName,
          payment.invoiceReference,
          payment.fromAddress,
          payment.ledger,
          payment.txHash,
          payment.eventId,
        ];
      }),
    });
  } catch (error) {
    return csvFailure(safePageError(error));
  }
}
