import type { IngestionCursorStatus, OperatorStatus } from './service.js';

/** From best to worst. */
const VERDICTS = ['ok', 'disabled', 'starting', 'stalled', 'failing'] as const;
export type WorkerHealth = (typeof VERDICTS)[number];

const MIN_PATIENCE_MS = 2 * 60_000;

/**
 * Judges the worker by whether it still moves forward. Testnet closes a ledger
 * every few seconds, so a cursor that stands still means payments are not being
 * read, whatever the reason. One failed poll between two good ones is normal.
 * With several assets the worst one counts: its payments are missing all the same.
 */
export function workerHealth({ ingestion }: OperatorStatus, now: Date): WorkerHealth {
  if (!ingestion.enabled) {
    return 'disabled';
  }
  const patience = Math.max(MIN_PATIENCE_MS, 3 * ingestion.pollIntervalMs);
  const ranks = ingestion.streams.map(({ cursor }) =>
    VERDICTS.indexOf(streamHealth(cursor, patience, now)),
  );
  return VERDICTS[Math.max(...ranks)] ?? 'starting';
}

function streamHealth(
  cursor: IngestionCursorStatus | null,
  patience: number,
  now: Date,
): WorkerHealth {
  if (cursor === null) {
    return 'starting';
  }
  if (now.getTime() - Date.parse(cursor.updatedAt) <= patience) {
    return 'ok';
  }
  return cursor.lastStatus === 'failed' ? 'failing' : 'stalled';
}

export function isWorkerHealthy(health: WorkerHealth): boolean {
  return health === 'ok' || health === 'disabled';
}
