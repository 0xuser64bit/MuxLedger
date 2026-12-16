import type { DatabaseHealth } from '../db/client.js';
import type { Logger } from '../lib/logger.js';

export interface StartWorkerOptions {
  readonly logger: Logger;
  readonly database: DatabaseHealth;
}

export interface WorkerRuntime {
  stop(): Promise<void>;
}

/**
 * Starts the foundation worker lifecycle. It verifies database reachability,
 * logs start/stop events, and owns shutdown. No polling, queue consumption, or
 * ingestion runs in the foundation.
 */
export function startWorker({ logger, database }: StartWorkerOptions): WorkerRuntime {
  database.ping();

  let stopped = false;
  logger.info('worker.started');

  return {
    async stop(): Promise<void> {
      if (stopped) {
        return;
      }
      stopped = true;
      database.close();
      logger.info('worker.stopped');
    },
  };
}
