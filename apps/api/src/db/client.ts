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

const CANONICAL_UNSIGNED = /^(0|[1-9][0-9]*)$/;

const INVALID_STORED_AMOUNT = 'Invalid stored amount';

/**
 * Registers deterministic helper functions used by operator read models:
 * - `muxledger_contains(value, query)`: Unicode-aware case-insensitive
 *   substring match for SQL search filters.
 * - `muxledger_sum_amounts(value)`: exact arbitrary-precision decimal sum
 *   returned as a canonical string; never uses floating-point arithmetic.
 */
function registerReadHelpers(sqlite: Sqlite.Database): void {
  sqlite.function(
    'muxledger_contains',
    { deterministic: true },
    (value: unknown, query: unknown): number => {
      if (typeof value !== 'string' || typeof query !== 'string' || query.length === 0) {
        return 0;
      }
      return value.toLowerCase().includes(query.toLowerCase()) ? 1 : 0;
    },
  );

  sqlite.aggregate<bigint>('muxledger_sum_amounts', {
    start: () => 0n,
    step: (total, value) => {
      if (typeof value !== 'string' || !CANONICAL_UNSIGNED.test(value)) {
        throw new Error(INVALID_STORED_AMOUNT);
      }
      return total + BigInt(value);
    },
    result: (total) => total.toString(10),
  });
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
  registerReadHelpers(sqlite);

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
