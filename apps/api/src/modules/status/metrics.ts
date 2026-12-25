import type { Books } from '../books/service.js';
import type { WebhookDeliveryStatus } from '../webhooks/service.js';
import type { OperatorStatus } from './service.js';
import { isWorkerHealthy, workerHealth } from './worker-health.js';

export const METRICS_CONTENT_TYPE = 'text/plain; version=0.0.4; charset=utf-8';

const BOOKS_STATUSES: readonly Books['status'][] = [
  'balanced',
  'mismatch',
  'catching_up',
  'unchecked',
];

export interface MetricsInput {
  readonly status: OperatorStatus;
  readonly books: Books;
  readonly webhooks: Readonly<Record<WebhookDeliveryStatus, number>>;
  readonly now: Date;
}

/**
 * What an operator should be woken up for, in the Prometheus text format.
 * Prometheus stores floats, so amounts here are for alerts, not for accounting.
 */
export function renderMetrics({ status, books, webhooks, now }: MetricsInput): string {
  const lines: string[] = [];
  const gauge = (
    name: string,
    help: string,
    samples: readonly (readonly [label: string, value: number | string])[],
  ): void => {
    lines.push(`# HELP muxledger_${name} ${help}`, `# TYPE muxledger_${name} gauge`);
    for (const [label, value] of samples) {
      lines.push(`muxledger_${name}${label} ${value}`);
    }
  };

  const { cursor } = status.ingestion;
  gauge('worker_healthy', '1 while the worker keeps reading ledgers, or is disabled.', [
    ['', isWorkerHealthy(workerHealth(status, now)) ? 1 : 0],
  ]);
  if (cursor !== null) {
    gauge('ingestion_progress_timestamp_seconds', 'When the worker last moved forward.', [
      ['', Date.parse(cursor.updatedAt) / 1000],
    ]);
    if (cursor.latestLedger !== null && cursor.nextLedger !== null) {
      gauge('ingestion_lag_ledgers', 'Closed ledgers the worker has not read yet.', [
        ['', Math.max(0, cursor.latestLedger - cursor.nextLedger + 1)],
      ]);
    }
  }
  gauge(
    'books_status',
    '1 for the current verdict on the books.',
    BOOKS_STATUSES.map((name) => [`{status="${name}"}`, books.status === name ? 1 : 0]),
  );
  if (books.differenceMinor !== null) {
    gauge('books_difference_minor', 'On-chain balance minus expected balance, in base units.', [
      ['', books.differenceMinor],
    ]);
  }
  gauge(
    'webhook_deliveries',
    'Webhook deliveries by status.',
    Object.entries(webhooks).map(([name, value]) => [`{status="${name}"}`, value]),
  );
  return `${lines.join('\n')}\n`;
}
