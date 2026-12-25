import process from 'node:process';

import { buildApp } from './app.js';
import { loadLocalEnvFile } from './config/load-dotenv.js';
import { loadRuntimeConfigOrExit } from './config/load-runtime-config.js';
import { createDatabase, type DatabaseClient } from './db/client.js';
import { assertMigrated, resolveMigrationsFolder } from './db/migrate.js';
import { createLogger, type Logger } from './lib/logger.js';

function installShutdownHandlers(logger: Logger, app: ReturnType<typeof buildApp>): void {
  let shuttingDown = false;

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info({ signal }, 'server.stopping');

    try {
      await app.close();
      logger.info('server.stopped');
    } catch (error) {
      logger.error({ err: error }, 'server.shutdown_failed');
      process.exitCode = 1;
    }
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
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
    logger.fatal({ err: error }, 'server.database_open_failed');
    process.exitCode = 1;
    return;
  }

  try {
    assertMigrated(database, resolveMigrationsFolder(import.meta.dirname));
  } catch (error) {
    logger.fatal({ err: error }, 'server.database_not_migrated');
    database.close();
    process.exitCode = 1;
    return;
  }

  const app = buildApp({ config, logger, database });
  installShutdownHandlers(logger, app);

  try {
    const address = await app.listen({ host: config.HOST, port: config.PORT });
    logger.info({ address, host: config.HOST, port: config.PORT }, 'server.started');
  } catch (error) {
    logger.fatal({ err: error }, 'server.start_failed');
    process.exitCode = 1;
    await app.close().catch(() => undefined);
  }
}

void main();
