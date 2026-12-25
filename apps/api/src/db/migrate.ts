import { existsSync, readFileSync } from 'node:fs';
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
 * Stops a process that would run on tables older than its code. A database that
 * is newer is allowed, so that a release can be rolled back without its data.
 */
export function assertMigrated(database: DatabaseClient, migrationsFolder: string): void {
  const journal = JSON.parse(
    readFileSync(path.join(migrationsFolder, 'meta', '_journal.json'), 'utf8'),
  ) as { entries: { when: number }[] };
  const expected = Math.max(...journal.entries.map(({ when }) => when));

  const recorded = database.sqlite
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
    .get();
  const applied =
    recorded === undefined
      ? null
      : (database.sqlite
          .prepare('SELECT max(created_at) FROM __drizzle_migrations')
          .pluck()
          .get() as number | null);
  if (applied === null || applied < expected) {
    throw new Error(
      'The database schema is out of date. Back it up, then run the migrations: `pnpm db:migrate`, or `node dist/db/migrate-cli.js` in a container.',
    );
  }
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
