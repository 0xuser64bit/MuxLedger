import type { InvoiceStatus } from './api-client';
import { firstParam, type AttributionKind } from './console';
import { uuidParam } from './ids';

type Params = Readonly<Record<string, string | string[] | undefined>>;

const INVOICE_STATUSES: readonly string[] = ['unpaid', 'partial', 'paid', 'overpaid'];
const ATTRIBUTIONS: readonly string[] = ['invoice', 'customer', 'unmatched'];

function parseCommon(params: Params) {
  const q = (firstParam(params.q) ?? '').trim().slice(0, 100);
  return { q: q === '' ? undefined : q, customerId: uuidParam(params.customerId) };
}

/** Reads the filters of a list from its URL. The list and its export must agree on them. */
export function parseInvoiceFilters(params: Params) {
  const status = firstParam(params.status) ?? '';
  return {
    ...parseCommon(params),
    status: INVOICE_STATUSES.includes(status) ? (status as InvoiceStatus) : undefined,
  };
}

export function parsePaymentFilters(params: Params) {
  const attribution = firstParam(params.attribution) ?? '';
  return {
    ...parseCommon(params),
    attribution: ATTRIBUTIONS.includes(attribution) ? (attribution as AttributionKind) : undefined,
  };
}
