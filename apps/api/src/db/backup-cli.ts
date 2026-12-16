import { mkdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { loadLocalEnvFile } from '../config/load-dotenv.js';
import { loadRuntimeConfigOrExit } from '../config/load-runtime-config.js';
import { createLogger } from '../lib/logger.js';
import { createDatabase } from './client.js';

async function main(): Promise<void> {
  loadLocalEnvFile();
  const config = loadRuntimeConfigOrExit();
  if (!config) {
    return;
  }

  const logger = createLogger(config);
  const rawTarget = process.argv[2];
  if (typeof rawTarget !== 'string' || rawTarget.length === 0) {
    logger.error('db.backup_usage: pass a destination path, e.g. pnpm db:backup ./data/backup.db');
    process.exitCode = 1;
    return;
  }

  if (config.DATABASE_PATH === ':memory:') {
    logger.error('db.backup_failed: cannot back up an in-memory database');
    process.exitCode = 1;
    return;
  }

  const target = path.resolve(rawTarget);
  if (target === path.resolve(config.DATABASE_PATH)) {
    logger.error('db.backup_failed: destination must differ from DATABASE_PATH');
    process.exitCode = 1;
    return;
  }

  let database;
  try {
    mkdirSync(path.dirname(target), { recursive: true });
    database = createDatabase({ path: config.DATABASE_PATH });
    database.ping();
    await database.sqlite.backup(target);
    logger.info({ target }, 'db.backup_completed');
  } catch (error) {
    logger.error({ err: error }, 'db.backup_failed');
    process.exitCode = 1;
  } finally {
    database?.close();
  }
}

void main();
