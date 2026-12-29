import type { DatabaseHealth } from '../db/client.js';
import type { Logger } from '../lib/logger.js';
import { IngestionAbortedError } from '../modules/ingestion/errors.js';

export interface WorkerIngestion {
  readonly streamKey: string;
  pollOnce(signal?: AbortSignal): Promise<unknown>;
}

export interface WorkerWebhooks {
  deliverDue(signal?: AbortSignal): Promise<void>;
}

export interface StartWorkerOptions {
  readonly logger: Logger;
  readonly database: DatabaseHealth;
  /** One per accepted asset. */
  readonly ingestion?: readonly WorkerIngestion[];
  readonly webhooks?: WorkerWebhooks | undefined;
  readonly pollIntervalMs?: number | undefined;
}

export interface WorkerRuntime {
  stop(): Promise<void>;
}

const DISABLED_KEEPALIVE_MS = 60_000;
const WEBHOOK_INTERVAL_MS = 2_000;

/**
 * Runs `task` now and then every `intervalMs`, never overlapping itself.
 * Failures are logged and retried on the next tick.
 */
function startLoop(
  task: (signal: AbortSignal) => Promise<unknown>,
  intervalMs: number,
  onError: (error: unknown) => void,
): () => Promise<void> {
  const controller = new AbortController();
  let active: Promise<void> | null = null;

  const run = (): void => {
    if (active !== null) {
      return;
    }
    active = task(controller.signal)
      .then(
        () => undefined,
        (error: unknown) => {
          if (!(error instanceof IngestionAbortedError) && !controller.signal.aborted) {
            onError(error);
          }
        },
      )
      .finally(() => {
        active = null;
      });
  };

  run();
  const interval = setInterval(run, intervalMs);
  return async () => {
    clearInterval(interval);
    controller.abort();
    await active;
  };
}

/**
 * Starts one ingestion loop per asset and webhook delivery, all independent: one
 * asset that cannot be read, or a slow webhook receiver, does not delay the rest. `stop()` aborts both, waits for work in
 * flight, closes the database, and is idempotent.
 */
export function startWorker({
  logger,
  database,
  ingestion = [],
  webhooks,
  pollIntervalMs = 5000,
}: StartWorkerOptions): WorkerRuntime {
  database.ping();

  let stopped = false;
  const stopLoops: (() => Promise<void>)[] = [];
  // Without a loop, nothing else would keep the process alive until a signal.
  const keepAlive = setInterval(() => undefined, DISABLED_KEEPALIVE_MS);

  logger.info('worker.started');

  if (ingestion.length > 0) {
    logger.info({ pollIntervalMs, assets: ingestion.length }, 'worker.ingestion_enabled');
    for (const stream of ingestion) {
      stopLoops.push(
        startLoop(
          (signal) => stream.pollOnce(signal),
          pollIntervalMs,
          (error) =>
            logger.error({ err: error, streamKey: stream.streamKey }, 'ingestion.poll_failed'),
        ),
      );
    }
  } else {
    logger.info('worker.ingestion_disabled');
  }

  if (webhooks) {
    logger.info('worker.webhooks_enabled');
    stopLoops.push(
      startLoop(
        (signal) => webhooks.deliverDue(signal),
        WEBHOOK_INTERVAL_MS,
        (error) => logger.error({ err: error }, 'webhook.dispatch_failed'),
      ),
    );
  }

  return {
    async stop(): Promise<void> {
      if (stopped) {
        return;
      }
      stopped = true;
      clearInterval(keepAlive);
      await Promise.all(stopLoops.map((stop) => stop()));
      database.close();
      logger.info('worker.stopped');
    },
  };
}
