import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import type { DatabaseClient } from './client.js';

/**
 * Applies committed Drizzle migrations in journal order. Drizzle records
 * applied migrations in SQLite, so replaying this function is idempotent.
 */
export function runMigrations(database: DatabaseClient, migrationsFolder: string): void {
  migrate(database.db, { migrationsFolder });
}

/**
 * Finds the committed `drizzle/` directory from either a source module
 * (`apps/api/src/db`) or a bundled module (`apps/api/dist/db`), falling back to
 * `cwd/drizzle`.
 */
export function resolveMigrationsFolder(
  moduleDirectory: string,
  cwd: string = process.cwd(),
): string {
  const candidates = [
    path.resolve(moduleDirectory, '../drizzle'),
    path.resolve(moduleDirectory, '../../drizzle'),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  return path.resolve(cwd, 'drizzle');
}
