import type { Invoice, OperatorStatus, Payment } from './api-client';

export const STELLAR_EXPERT_TESTNET = 'https://stellar.expert/explorer/testnet';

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

export function stellarExpertTxUrl(txHash: string): string {
  return `${STELLAR_EXPERT_TESTNET}/tx/${encodeURIComponent(txHash)}`;
}

export function stellarExpertContractUrl(contractId: string): string {
  return `${STELLAR_EXPERT_TESTNET}/contract/${encodeURIComponent(contractId)}`;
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

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function sortByCreatedAtDesc<T extends { readonly createdAt: string; readonly id: string }>(
  items: readonly T[],
): T[] {
  return [...items].sort((left, right) => {
    if (left.createdAt !== right.createdAt) {
      return left.createdAt < right.createdAt ? 1 : -1;
    }
    return left.id < right.id ? 1 : -1;
  });
}

export function sortPaymentsNewest(payments: readonly Payment[]): Payment[] {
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

/**
 * Derives the operator-facing ingestion status from the last worker report.
 * Never claims the worker is healthy when its telemetry is missing or stale.
 */
export function summarizeIngestion(
  status: OperatorStatus,
  nowMs: number = Date.now(),
): IngestionSummary {
  const { enabled, pollIntervalMs, cursor } = status.ingestion;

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

  if (cursor.lastStatus === 'failed') {
    return {
      tone: 'danger',
      label: 'Ingestion halted on error',
      detail:
        cursor.lastErrorCode !== null
          ? `The last poll failed (${cursor.lastErrorCode}). The cursor stayed at ledger ${cursor.nextLedger} so the range will be retried.`
          : `The last poll failed. The cursor stayed at ledger ${cursor.nextLedger} so the range will be retried.`,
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
    cursor.latestLedger === null ? null : Math.max(cursor.latestLedger - cursor.nextLedger, 0);
  const detail =
    behind === null
      ? 'The worker is polling Stellar RPC.'
      : behind <= status.ingestion.confirmationLag + 1
        ? 'Cursor is within the confirmation window.'
        : `Cursor is ${pluralize(behind, 'ledger')} behind the RPC head and catching up.`;

  return {
    tone: 'ok',
    label: 'Listening on testnet',
    detail,
    stale: false,
  };
}

export function invoiceIsOpen(status: Invoice['status']): boolean {
  return status === 'unpaid' || status === 'partial';
}
