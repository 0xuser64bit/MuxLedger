import type { OperatorStatus } from './service.js';

export type WorkerHealth = 'ok' | 'disabled' | 'starting' | 'stalled' | 'failing';

const MIN_PATIENCE_MS = 2 * 60_000;

/**
 * Judges the worker by whether it still moves forward. Testnet closes a ledger
 * every few seconds, so a cursor that stands still means payments are not being
 * read, whatever the reason. One failed poll between two good ones is normal.
 */
export function workerHealth({ ingestion }: OperatorStatus, now: Date): WorkerHealth {
  if (!ingestion.enabled) {
    return 'disabled';
  }
  if (ingestion.cursor === null) {
    return 'starting';
  }
  const patience = Math.max(MIN_PATIENCE_MS, 3 * ingestion.pollIntervalMs);
  if (now.getTime() - Date.parse(ingestion.cursor.updatedAt) <= patience) {
    return 'ok';
  }
  return ingestion.cursor.lastStatus === 'failed' ? 'failing' : 'stalled';
}

export function isWorkerHealthy(health: WorkerHealth): boolean {
  return health === 'ok' || health === 'disabled';
}
