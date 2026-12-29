import type { NextRequest } from 'next/server';

import { formatPlainAmount } from '../../../../lib/amount';
import { parseInvoiceFilters } from '../../../../lib/list-filters';
import { loadConsoleContext, safePageError } from '../../../../lib/server/console';
import { csvFailure, csvResponse } from '../../../../lib/server/csv';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<Response> {
  const { api, assets } = await loadConsoleContext();
  const filters = parseInvoiceFilters(Object.fromEntries(request.nextUrl.searchParams));
  try {
    const { items, total } = await api.exportInvoices(filters);
    return csvResponse({
      name: 'invoices',
      total,
      header: [
        'Invoice',
        'Customer',
        'Status',
        'Expected',
        'Received',
        'Outstanding',
        'Asset',
        'Created at (UTC)',
        'Invoice ID',
      ],
      rows: items.map((invoice) => {
        const asset = assets.of(invoice.assetContractId);
        return [
          invoice.reference,
          invoice.customerName,
          invoice.status,
          formatPlainAmount(invoice.amountMinor, asset),
          formatPlainAmount(invoice.paidAmountMinor, asset),
          formatPlainAmount(invoice.outstandingAmountMinor, asset),
          asset?.code ?? 'base units',
          invoice.createdAt,
          invoice.id,
        ];
      }),
    });
  } catch (error) {
    return csvFailure(safePageError(error));
  }
}
