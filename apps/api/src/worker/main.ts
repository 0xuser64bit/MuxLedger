import process from 'node:process';

import { loadLocalEnvFile } from '../config/load-dotenv.js';
import { loadRuntimeConfigOrExit } from '../config/load-runtime-config.js';
import { createDatabase, type DatabaseClient } from '../db/client.js';
import { createLogger, type Logger } from '../lib/logger.js';
import { startWorker, type WorkerRuntime } from './runtime.js';

function waitForShutdownSignal(logger: Logger, runtime: WorkerRuntime): Promise<void> {
  return new Promise((resolve) => {
    let shuttingDown = false;
    // A pending Promise or signal listener alone does not keep Node alive.
    // This idle handle keeps the worker process running until shutdown.
    const keepAlive = setInterval(() => undefined, 60_000);

    const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
      if (shuttingDown) {
        return;
      }
      shuttingDown = true;
      clearInterval(keepAlive);
      logger.info({ signal }, 'worker.stopping');

      try {
        await runtime.stop();
      } catch (error) {
        logger.error({ err: error }, 'worker.shutdown_failed');
        process.exitCode = 1;
      }

      resolve();
    };

    process.once('SIGINT', () => {
      void shutdown('SIGINT');
    });
    process.once('SIGTERM', () => {
      void shutdown('SIGTERM');
    });
  });
}

async function main(): Promise<void> {
  loadLocalEnvFile();
  const config = loadRuntimeConfigOrExit();

  if (!config) {
    return;
  }

  const logger = createLogger(config);
  let database: DatabaseClient;

  try {
    database = createDatabase({ path: config.DATABASE_PATH });
  } catch (error) {
    logger.fatal({ err: error }, 'worker.database_open_failed');
    process.exitCode = 1;
    return;
  }

  let runtime: WorkerRuntime;
  try {
    runtime = startWorker({ logger, database });
  } catch (error) {
    logger.fatal({ err: error }, 'worker.start_failed');
    try {
      database.close();
    } catch {
      /* preserve the original startup failure */
    }
    process.exitCode = 1;
    return;
  }

  await waitForShutdownSignal(logger, runtime);
}

void main();
