import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createDatabase, type DatabaseClient } from '../src/db/client.js';

const directories: string[] = [];
const databases: DatabaseClient[] = [];

function makeTempDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'muxledger-db-'));
  directories.push(directory);
  return directory;
}

afterEach(() => {
  for (const database of databases.splice(0)) {
    database.close();
  }
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('createDatabase', () => {
  it('opens an in-memory database with safety pragmas and a working ping', () => {
    const database = createDatabase({ path: ':memory:' });
    databases.push(database);

    expect(() => database.ping()).not.toThrow();
    expect(database.sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(database.sqlite.pragma('busy_timeout', { simple: true })).toBe(5000);
    expect(database.sqlite.pragma('journal_mode', { simple: true })).toBe('memory');
  });

  it('creates missing parent directories and uses WAL for file databases', () => {
    const directory = makeTempDirectory();
    const databasePath = path.join(directory, 'nested', 'state', 'muxledger.db');

    const database = createDatabase({ path: databasePath });
    databases.push(database);

    expect(existsSync(databasePath)).toBe(true);
    expect(database.sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(database.sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(() => database.ping()).not.toThrow();
  });

  it('closes idempotently', () => {
    const database = createDatabase({ path: ':memory:' });

    expect(() => database.close()).not.toThrow();
    expect(() => database.close()).not.toThrow();
  });
});
