import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { afterEach, describe, expect, it } from 'vitest';

import { createDatabase, type DatabaseClient } from '../src/db/client.js';
import { resolveMigrationsFolder, runMigrations } from '../src/db/migrate.js';

const directories: string[] = [];
const databases: DatabaseClient[] = [];

function makeTempDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'muxledger-migrations-'));
  directories.push(directory);
  return directory;
}

function writeMigrationFixture(): string {
  const directory = path.join(makeTempDirectory(), 'migrations');
  mkdirSync(path.join(directory, 'meta'), { recursive: true });

  writeFileSync(
    path.join(directory, 'meta', '_journal.json'),
    JSON.stringify({
      version: '7',
      dialect: 'sqlite',
      entries: [
        { idx: 0, version: '6', when: 1, tag: '0000_probe', breakpoints: true },
        { idx: 1, version: '6', when: 2, tag: '0001_seed', breakpoints: true },
      ],
    }),
    'utf8',
  );
  writeFileSync(
    path.join(directory, '0000_probe.sql'),
    'CREATE TABLE migration_probe (id INTEGER PRIMARY KEY, label TEXT NOT NULL);\n',
    'utf8',
  );
  writeFileSync(
    path.join(directory, '0001_seed.sql'),
    "INSERT INTO migration_probe (id, label) VALUES (1, 'applied');\n",
    'utf8',
  );

  return directory;
}

function migrationCount(database: DatabaseClient): number {
  const row = database.sqlite
    .prepare('SELECT COUNT(*) AS count FROM __drizzle_migrations')
    .get() as { count: number };
  return row.count;
}

afterEach(() => {
  for (const database of databases.splice(0)) {
    database.close();
  }
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('runMigrations', () => {
  it('applies pending migrations in order and is idempotent on replay', () => {
    const fixture = writeMigrationFixture();
    const database = createDatabase({ path: ':memory:' });
    databases.push(database);

    runMigrations(database, fixture);

    const row = database.sqlite.prepare('SELECT label FROM migration_probe WHERE id = 1').get() as
      { label: string } | undefined;
    expect(row?.label).toBe('applied');
    expect(migrationCount(database)).toBe(2);

    expect(() => runMigrations(database, fixture)).not.toThrow();
    expect(migrationCount(database)).toBe(2);
  });

  it('applies the committed baseline migration to a fresh database', () => {
    const database = createDatabase({ path: ':memory:' });
    databases.push(database);
    const migrationsFolder = resolveMigrationsFolder(path.join(process.cwd(), 'src', 'db'));

    expect(migrationsFolder).toBe(path.join(process.cwd(), 'drizzle'));
    expect(() => runMigrations(database, migrationsFolder)).not.toThrow();
    expect(migrationCount(database)).toBe(5);
    expect(() => runMigrations(database, migrationsFolder)).not.toThrow();
    expect(migrationCount(database)).toBe(5);
    const indexes = database.sqlite
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND name IN ('customers_created_at_id_idx', 'invoices_created_at_id_idx', 'destinations_created_at_id_idx', 'chain_payments_newest_idx') ORDER BY name",
      )
      .all() as { name: string }[];
    expect(indexes.map((row) => row.name)).toEqual([
      'chain_payments_newest_idx',
      'customers_created_at_id_idx',
      'destinations_created_at_id_idx',
      'invoices_created_at_id_idx',
    ]);
  });

  it('resolves the migrations folder when running from bundled dist output', () => {
    expect(resolveMigrationsFolder(path.join(process.cwd(), 'dist', 'db'))).toBe(
      path.join(process.cwd(), 'drizzle'),
    );
  });

  it('falls back to cwd/drizzle when no bundled or source candidate exists', () => {
    const directory = makeTempDirectory();

    expect(resolveMigrationsFolder(path.join(directory, 'unknown'), directory)).toBe(
      path.join(directory, 'drizzle'),
    );
  });
});
