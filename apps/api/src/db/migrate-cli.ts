import process from 'node:process';

import { loadRuntimeConfigOrExit } from '../config/load-runtime-config.js';
import { loadLocalEnvFile } from '../config/load-dotenv.js';
import { createLogger } from '../lib/logger.js';
import { createDatabase, type DatabaseClient } from './client.js';
import { resolveMigrationsFolder, runMigrations } from './migrate.js';

function main(): void {
  loadLocalEnvFile();
  const config = loadRuntimeConfigOrExit();

  if (!config) {
    return;
  }

  const logger = createLogger(config);
  let database: DatabaseClient | undefined;

  try {
    database = createDatabase({ path: config.DATABASE_PATH });
    const migrationsFolder = resolveMigrationsFolder(import.meta.dirname);
    logger.info({ migrationsFolder }, 'database.migrations_started');
    runMigrations(database, migrationsFolder);
    logger.info('database.migrations_applied');
  } catch (error) {
    logger.error({ err: error }, 'database.migrations_failed');
    process.exitCode = 1;
  } finally {
    database?.close();
  }
}

main();
