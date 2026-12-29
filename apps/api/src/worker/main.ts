import process from 'node:process';

import { createSorobanRpcClient } from '@muxledger/stellar';

import { acceptedAssets } from '../config/env.js';
import { loadLocalEnvFile } from '../config/load-dotenv.js';
import { loadRuntimeConfigOrExit } from '../config/load-runtime-config.js';
import { createDatabase, type DatabaseClient } from '../db/client.js';
import { assertMigrated, resolveMigrationsFolder } from '../db/migrate.js';
import { createLogger, type Logger } from '../lib/logger.js';
import { IngestionService } from '../modules/ingestion/service.js';
import { WebhookDispatcher } from '../modules/webhooks/service.js';
import { startWorker, type WorkerRuntime } from './runtime.js';

function waitForShutdownSignal(logger: Logger, runtime: WorkerRuntime): Promise<void> {
  return new Promise((resolve) => {
    let shuttingDown = false;

    const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
      if (shuttingDown) {
        return;
      }
      shuttingDown = true;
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

  try {
    assertMigrated(database, resolveMigrationsFolder(import.meta.dirname));
  } catch (error) {
    logger.fatal({ err: error }, 'worker.database_not_migrated');
    database.close();
    process.exitCode = 1;
    return;
  }

  let runtime: WorkerRuntime;
  try {
    let ingestion: IngestionService[] = [];

    if (config.INGESTION_ENABLED) {
      const rpc = createSorobanRpcClient({
        rpcUrl: config.STELLAR_RPC_URL,
        timeoutMs: 10_000,
      });
      ingestion = acceptedAssets(config).map(
        (assetContractId) =>
          new IngestionService({
            database,
            rpc,
            logger,
            contractId: config.STELLAR_CONTRACT_ID,
            assetContractId,
            confirmationLag: config.INGESTION_CONFIRMATION_LAG,
            startLedger: config.INGESTION_START_LEDGER,
            webhooksEnabled: config.WEBHOOK_URL !== undefined,
          }),
      );
    }

    const webhooks =
      config.WEBHOOK_URL !== undefined && config.WEBHOOK_SECRET !== undefined
        ? new WebhookDispatcher({
            database,
            logger,
            url: config.WEBHOOK_URL,
            secret: config.WEBHOOK_SECRET,
          })
        : undefined;

    runtime = startWorker({
      logger,
      database,
      ingestion,
      webhooks,
      pollIntervalMs: config.INGESTION_POLL_INTERVAL_MS,
    });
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
