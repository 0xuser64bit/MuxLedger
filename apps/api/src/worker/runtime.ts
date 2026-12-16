import type { DatabaseHealth } from '../db/client.js';
import type { Logger } from '../lib/logger.js';
import { IngestionAbortedError } from '../modules/ingestion/errors.js';

export interface WorkerIngestion {
  pollOnce(signal?: AbortSignal): Promise<unknown>;
}

export interface StartWorkerOptions {
  readonly logger: Logger;
  readonly database: DatabaseHealth;
  readonly ingestion?: WorkerIngestion | undefined;
  readonly pollIntervalMs?: number | undefined;
}

export interface WorkerRuntime {
  stop(): Promise<void>;
}

const DISABLED_KEEPALIVE_MS = 60_000;

/**
 * Starts the worker lifecycle and optional RPC ingestion loop.
 *
 * Polls are sequential (never overlapping), errors are logged and retried on
 * the next interval without advancing cursors, and `stop()` aborts between
 * requests, waits for the in-flight poll, closes the database, and is
 * idempotent. With ingestion disabled, an idle interval keeps the process alive
 * until a shutdown signal arrives.
 */
export function startWorker({
  logger,
  database,
  ingestion,
  pollIntervalMs = 5000,
}: StartWorkerOptions): WorkerRuntime {
  database.ping();

  let stopped = false;
  let activePoll: Promise<void> | null = null;
  const abortController = new AbortController();

  const runPoll = (): void => {
    if (stopped || activePoll !== null || !ingestion) {
      return;
    }

    activePoll = (async () => {
      try {
        await ingestion.pollOnce(abortController.signal);
      } catch (error) {
        if (error instanceof IngestionAbortedError || abortController.signal.aborted) {
          return;
        }
        logger.error({ err: error }, 'ingestion.poll_failed');
      } finally {
        activePoll = null;
      }
    })();
  };

  logger.info('worker.started');

  let interval: ReturnType<typeof setInterval>;
  if (ingestion) {
    logger.info({ pollIntervalMs }, 'worker.ingestion_enabled');
    runPoll();
    interval = setInterval(runPoll, pollIntervalMs);
  } else {
    logger.info('worker.ingestion_disabled');
    interval = setInterval(() => undefined, DISABLED_KEEPALIVE_MS);
  }

  return {
    async stop(): Promise<void> {
      if (stopped) {
        return;
      }
      stopped = true;
      clearInterval(interval);

      if (ingestion) {
        abortController.abort();
        const inFlight = activePoll;
        if (inFlight) {
          await inFlight;
        }
      }

      database.close();
      logger.info('worker.stopped');
    },
  };
}
