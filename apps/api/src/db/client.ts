import { mkdirSync } from 'node:fs';
import path from 'node:path';

import Sqlite from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';

import * as schema from './schema.js';

export type DrizzleDatabase = BetterSQLite3Database<typeof schema>;

export interface DatabaseHealth {
  ping(): void;
  close(): void;
}

export interface DatabaseClient extends DatabaseHealth {
  readonly db: DrizzleDatabase;
  readonly sqlite: Sqlite.Database;
}

export interface CreateDatabaseOptions {
  /** File path, or `:memory:` for an in-memory test database. */
  readonly path: string;
}

/**
 * Opens SQLite through better-sqlite3 and wraps it with Drizzle. File-backed
 * databases use WAL journaling; every connection enables foreign keys and a
 * busy timeout. Parent directories for file paths are created on demand.
 */
export function createDatabase({ path: databasePath }: CreateDatabaseOptions): DatabaseClient {
  const isMemory = databasePath === ':memory:';

  if (!isMemory) {
    mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
  }

  const sqlite = new Sqlite(databasePath);

  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  if (!isMemory) {
    sqlite.pragma('journal_mode = WAL');
  }

  const db = drizzle(sqlite, { schema });

  return {
    db,
    sqlite,
    ping(): void {
      sqlite.prepare('SELECT 1 AS ok').get();
    },
    close(): void {
      if (sqlite.open) {
        sqlite.close();
      }
    },
  };
}
