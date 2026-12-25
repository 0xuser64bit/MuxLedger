import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import Sqlite from 'better-sqlite3';

import { loadLocalEnvFile } from '../config/load-dotenv.js';
import { loadRuntimeConfigOrExit } from '../config/load-runtime-config.js';
import { createLogger } from '../lib/logger.js';
import { createDatabase } from './client.js';

/** A backup nobody can open is worse than none, because it is trusted. */
function assertIntact(file: string): void {
  const copy = new Sqlite(file, { readonly: true, fileMustExist: true });
  try {
    const result = copy.pragma('integrity_check', { simple: true });
    if (result !== 'ok') {
      throw new Error('The backup failed its integrity check. Delete it and look at the source.');
    }
  } finally {
    copy.close();
  }
}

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

  const source = path.resolve(config.DATABASE_PATH);
  if (!existsSync(source)) {
    logger.error('db.backup_failed: source database does not exist');
    process.exitCode = 1;
    return;
  }

  const target = path.resolve(rawTarget);
  if (target === source) {
    logger.error('db.backup_failed: destination must differ from DATABASE_PATH');
    process.exitCode = 1;
    return;
  }

  if (existsSync(target)) {
    logger.error('db.backup_failed: destination already exists; pass a new path');
    process.exitCode = 1;
    return;
  }

  let database;
  try {
    mkdirSync(path.dirname(target), { recursive: true });
    database = createDatabase({ path: config.DATABASE_PATH });
    database.ping();
    await database.sqlite.backup(target);
    assertIntact(target);
    logger.info({ target }, 'db.backup_completed');
  } catch (error) {
    logger.error({ err: error }, 'db.backup_failed');
    process.exitCode = 1;
  } finally {
    database?.close();
  }
}

void main();
