import type { AssetDisplayConfig } from '../config/env';
import {
  formatAmount,
  groupDecimalString,
  paymentProgressLabel,
  subtractDecimalStrings,
} from './amount';
import type { Invoice, OperatorStatus, Payment, PaymentWithRefund } from './api-client';

const STELLAR_EXPERT_TESTNET = 'https://stellar.expert/explorer/testnet';

export type AttributionKind = 'invoice' | 'customer' | 'unmatched';

export function paymentAttribution(payment: Payment): AttributionKind {
  if (payment.destinationId === null) {
    return 'unmatched';
  }
  if (payment.invoiceId === null) {
    return 'customer';
  }
  return 'invoice';
}

/** What an invoice has received, in one sentence. */
export function invoiceSummary(
  {
    status,
    amountMinor,
    paidAmountMinor,
  }: Pick<Invoice, 'status' | 'amountMinor' | 'paidAmountMinor'>,
  payments: readonly Pick<PaymentWithRefund, 'refundedAmountMinor'>[],
  asset: AssetDisplayConfig | null,
): string {
  switch (status) {
    case 'unpaid':
      return payments.length > 0 &&
        payments.every(({ refundedAmountMinor }) => refundedAmountMinor !== null)
        ? 'Everything that arrived was refunded.'
        : 'Nothing has arrived yet.';
    case 'partial':
      return `${paymentProgressLabel(paidAmountMinor, amountMinor)} of the expected amount has been received.`;
    case 'paid':
      return 'The expected amount has been received in full.';
    case 'overpaid':
      return `Received ${formatAmount(subtractDecimalStrings(paidAmountMinor, amountMinor), asset)} more than expected.`;
  }
}

export function baseScanTxUrl(hash: string): string {
  return `https://sepolia.basescan.org/tx/${encodeURIComponent(hash)}`;
}

export function stellarExpertTxUrl(txHash: string): string {
  return `${STELLAR_EXPERT_TESTNET}/tx/${encodeURIComponent(txHash)}`;
}

export function stellarExpertContractUrl(contractId: string): string {
  return `${STELLAR_EXPERT_TESTNET}/contract/${encodeURIComponent(contractId)}`;
}

/** An account or a contract: a payout address can be either. */
export function stellarExpertAddressUrl(address: string): string {
  return address.startsWith('C')
    ? stellarExpertContractUrl(address)
    : `https://stellar.expert/explorer/testnet/account/${address}`;
}

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export const CONSOLE_PAGE_SIZE = 25;
const MAX_PAGE_NUMBER = 40_000;

export function parsePageParam(value: string | string[] | undefined): number {
  const raw = firstParam(value);
  if (raw === undefined || !/^[1-9][0-9]*$/.test(raw)) {
    return 1;
  }
  const page = Number(raw);
  return Number.isSafeInteger(page) && page <= MAX_PAGE_NUMBER ? page : 1;
}

export function totalPagesFor(total: number, limit: number = CONSOLE_PAGE_SIZE): number {
  if (!Number.isFinite(total) || total <= 0 || limit <= 0) {
    return 1;
  }
  return Math.max(1, Math.ceil(total / limit));
}

export function paginationItems(
  current: number,
  totalPages: number,
): readonly (number | 'ellipsis')[] {
  if (totalPages <= 1) {
    return [];
  }
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  const items: (number | 'ellipsis')[] = [1];
  if (current > 4) {
    items.push('ellipsis');
  }
  const start = Math.max(2, current - 1);
  const end = Math.min(totalPages - 1, current + 1);
  for (let page = start; page <= end; page += 1) {
    items.push(page);
  }
  if (current < totalPages - 3) {
    items.push('ellipsis');
  }
  items.push(totalPages);
  return items;
}

export function buildPageHref(
  basePath: string,
  query: Readonly<Record<string, string | undefined>>,
  page: number,
): string {
  return `${basePath}${buildQueryString({
    ...query,
    page: page > 1 ? String(page) : undefined,
  })}`;
}

export function pageRangeLabel(total: number, offset: number, count: number): string {
  if (total === 0 || count === 0) {
    return '0';
  }
  return `${formatCount(offset + 1)}–${formatCount(offset + count)}`;
}

export function buildQueryString(params: Readonly<Record<string, string | undefined>>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value.length > 0) {
      search.set(key, value);
    }
  }
  const query = search.toString();
  return query.length > 0 ? `?${query}` : '';
}

/** 12000 as 12,000, like the amounts next to it. */
export function formatCount(count: number): string {
  return groupDecimalString(String(count));
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${formatCount(count)} ${count === 1 ? singular : plural}`;
}

export function sortPaymentsNewest<T extends Payment>(payments: readonly T[]): T[] {
  return [...payments].sort((left, right) => {
    if (left.ledger !== right.ledger) {
      return right.ledger - left.ledger;
    }
    if (left.transactionIndex !== right.transactionIndex) {
      return right.transactionIndex - left.transactionIndex;
    }
    if (left.operationIndex !== right.operationIndex) {
      return right.operationIndex - left.operationIndex;
    }
    return left.eventId < right.eventId ? 1 : -1;
  });
}

export type IngestionTone = 'ok' | 'warn' | 'danger' | 'neutral';

export interface IngestionSummary {
  readonly tone: IngestionTone;
  readonly label: string;
  readonly detail: string;
  readonly stale: boolean;
}

type IngestionStream = OperatorStatus['ingestion']['streams'][number];

const TONES_BY_URGENCY: readonly IngestionTone[] = ['danger', 'warn', 'neutral', 'ok'];

/** Each asset is read on its own, so one can stop alone. The worst of them is the status. */
export function summarizeIngestion(
  { ingestion }: OperatorStatus,
  nowMs: number = Date.now(),
): IngestionSummary & { readonly stream: IngestionStream } {
  const summaries = ingestion.streams.map((stream) => ({
    ...summarizeStream(ingestion, stream, nowMs),
    stream,
  }));
  const worst = TONES_BY_URGENCY.flatMap((tone) =>
    summaries.filter((summary) => summary.tone === tone),
  )[0];
  if (worst === undefined) {
    throw new Error('A status without any stream');
  }
  return worst;
}

/** Never says healthy when the last report is missing or old. */
function summarizeStream(
  { enabled, pollIntervalMs, confirmationLag }: OperatorStatus['ingestion'],
  { cursor }: IngestionStream,
  nowMs: number,
): IngestionSummary {
  if (!enabled) {
    return {
      tone: 'neutral',
      label: 'Ingestion disabled',
      detail: 'Worker polling is not enabled in this deployment configuration.',
      stale: false,
    };
  }

  if (cursor === null) {
    return {
      tone: 'warn',
      label: 'Awaiting worker report',
      detail: 'No ingestion poll has been recorded yet. Start the worker with ingestion enabled.',
      stale: true,
    };
  }

  const lastReportedAt = cursor.lastPolledAt ?? cursor.updatedAt;
  const reportedMs = Date.parse(lastReportedAt);
  const staleThreshold = Math.max(pollIntervalMs * 3, 15_000);
  const stale = Number.isNaN(reportedMs) || nowMs - reportedMs > staleThreshold;

  if (cursor.lastStatus === null) {
    return {
      tone: 'warn',
      label: 'Awaiting first poll',
      detail: 'The worker initialized its cursor but has not completed an ingestion poll yet.',
      stale: true,
    };
  }

  if (cursor.lastStatus === 'failed') {
    const location =
      cursor.nextLedger === null
        ? 'The cursor has not been initialized yet; the next poll will retry.'
        : `The cursor stayed at ledger ${cursor.nextLedger} so the range will be retried.`;
    return {
      tone: 'danger',
      label: 'Ingestion halted on error',
      detail:
        cursor.lastErrorCode !== null
          ? `The last poll failed (${cursor.lastErrorCode}). ${location}`
          : `The last poll failed. ${location}`,
      stale,
    };
  }

  if (stale) {
    return {
      tone: 'warn',
      label: 'Worker may be offline',
      detail:
        'No recent ingestion poll has been reported. Check that the worker process is running.',
      stale: true,
    };
  }

  const behind =
    cursor.latestLedger === null || cursor.nextLedger === null
      ? null
      : Math.max(cursor.latestLedger - cursor.nextLedger, 0);
  const detail =
    behind === null
      ? 'The worker is polling Stellar RPC.'
      : behind <= confirmationLag + 1
        ? 'Up to date with the latest ledger.'
        : `${pluralize(behind, 'ledger')} behind and catching up.`;

  return {
    tone: 'ok',
    label: 'Listening on testnet',
    detail,
    stale: false,
  };
}
