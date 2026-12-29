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
  /** One per accepted asset. */
  readonly books: readonly Books[];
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
    if (samples.length === 0) {
      return;
    }
    lines.push(`# HELP muxledger_${name} ${help}`, `# TYPE muxledger_${name} gauge`);
    for (const [label, value] of samples) {
      lines.push(`muxledger_${name}${label} ${value}`);
    }
  };

  gauge('worker_healthy', '1 while the worker keeps reading ledgers, or is disabled.', [
    ['', isWorkerHealthy(workerHealth(status, now)) ? 1 : 0],
  ]);
  gauge(
    'ingestion_progress_timestamp_seconds',
    'When the worker last moved forward.',
    status.ingestion.streams.flatMap(({ assetContractId, cursor }) =>
      cursor === null
        ? []
        : [[`{asset="${assetContractId}"}`, Date.parse(cursor.updatedAt) / 1000] as const],
    ),
  );
  gauge(
    'ingestion_lag_ledgers',
    'Closed ledgers the worker has not read yet.',
    status.ingestion.streams.flatMap(({ assetContractId, cursor }) =>
      cursor === null || cursor.latestLedger === null || cursor.nextLedger === null
        ? []
        : [
            [
              `{asset="${assetContractId}"}`,
              Math.max(0, cursor.latestLedger - cursor.nextLedger + 1),
            ] as const,
          ],
    ),
  );
  gauge(
    'books_status',
    '1 for the current verdict on the books.',
    books.flatMap((book) =>
      BOOKS_STATUSES.map(
        (name) =>
          [
            `{asset="${book.assetContractId}",status="${name}"}`,
            book.status === name ? 1 : 0,
          ] as const,
      ),
    ),
  );
  gauge(
    'books_difference_minor',
    'On-chain balance minus expected balance, in base units.',
    books.flatMap(({ assetContractId, differenceMinor }) =>
      differenceMinor === null ? [] : [[`{asset="${assetContractId}"}`, differenceMinor] as const],
    ),
  );
  gauge(
    'webhook_deliveries',
    'Webhook deliveries by status.',
    Object.entries(webhooks).map(([name, value]) => [`{status="${name}"}`, value]),
  );
  return `${lines.join('\n')}\n`;
}
