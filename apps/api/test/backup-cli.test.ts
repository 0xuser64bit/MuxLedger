import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { TEST_API_ACCESS_TOKEN, TEST_ASSET_CONTRACT_ID, TEST_CONTRACT_ID } from './helpers.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('db:backup CLI', () => {
  it('writes a consistent online backup that opens with the committed schema', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'muxledger-backup-cli-'));
    directories.push(directory);
    const databasePath = path.join(directory, 'source.db');
    const backupPath = path.join(directory, 'nested', 'backup.db');
    const tsxBin = path.resolve(process.cwd(), '../../node_modules/.bin/tsx');
    const env = {
      ...process.env,
      DATABASE_PATH: databasePath,
      LOG_LEVEL: 'silent',
      API_ACCESS_TOKEN: TEST_API_ACCESS_TOKEN,
      STELLAR_CONTRACT_ID: TEST_CONTRACT_ID,
      STELLAR_ASSET_CONTRACT_ID: TEST_ASSET_CONTRACT_ID,
    };

    const migrate = spawnSync(tsxBin, ['src/db/migrate-cli.ts'], {
      cwd: process.cwd(),
      env,
      encoding: 'utf8',
    });
    expect(migrate.status, migrate.stderr).toBe(0);

    const source = new Database(databasePath);
    source
      .prepare('INSERT INTO customers (id, name, external_ref, created_at) VALUES (?, ?, ?, ?)')
      .run('cust-1', 'Acme', 'crm-1', '2026-12-16T00:00:00.000Z');
    source.close();

    const backup = spawnSync(tsxBin, ['src/db/backup-cli.ts', backupPath], {
      cwd: process.cwd(),
      env,
      encoding: 'utf8',
    });
    expect(backup.status, backup.stderr).toBe(0);
    expect(existsSync(backupPath)).toBe(true);

    const copy = new Database(backupPath, { readonly: true });
    const customer = copy.prepare('SELECT id, name FROM customers WHERE id = ?').get('cust-1') as
      { id: string; name: string } | undefined;
    const tables = copy
      .prepare(
        "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'invoices'",
      )
      .get() as { count: number };
    copy.close();
    expect(customer).toEqual({ id: 'cust-1', name: 'Acme' });
    expect(tables.count).toBe(1);
  });

  it('fails safely when no destination path is provided', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'muxledger-backup-cli-'));
    directories.push(directory);
    const tsxBin = path.resolve(process.cwd(), '../../node_modules/.bin/tsx');
    const result = spawnSync(tsxBin, ['src/db/backup-cli.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATABASE_PATH: path.join(directory, 'source.db'),
        LOG_LEVEL: 'silent',
        API_ACCESS_TOKEN: TEST_API_ACCESS_TOKEN,
        STELLAR_CONTRACT_ID: TEST_CONTRACT_ID,
        STELLAR_ASSET_CONTRACT_ID: TEST_ASSET_CONTRACT_ID,
      },
      encoding: 'utf8',
    });
    expect(result.status).toBe(1);
  });

  it('fails safely when the source database does not exist', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'muxledger-backup-cli-'));
    directories.push(directory);
    const tsxBin = path.resolve(process.cwd(), '../../node_modules/.bin/tsx');
    const result = spawnSync(tsxBin, ['src/db/backup-cli.ts', path.join(directory, 'backup.db')], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATABASE_PATH: path.join(directory, 'missing.db'),
        LOG_LEVEL: 'silent',
        API_ACCESS_TOKEN: TEST_API_ACCESS_TOKEN,
        STELLAR_CONTRACT_ID: TEST_CONTRACT_ID,
        STELLAR_ASSET_CONTRACT_ID: TEST_ASSET_CONTRACT_ID,
      },
      encoding: 'utf8',
    });
    expect(result.status).toBe(1);
    expect(existsSync(path.join(directory, 'backup.db'))).toBe(false);
  });

  it('refuses to overwrite an existing backup target', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'muxledger-backup-cli-'));
    directories.push(directory);
    const databasePath = path.join(directory, 'source.db');
    const backupPath = path.join(directory, 'existing-backup.db');
    const tsxBin = path.resolve(process.cwd(), '../../node_modules/.bin/tsx');
    const env = {
      ...process.env,
      DATABASE_PATH: databasePath,
      LOG_LEVEL: 'silent',
      API_ACCESS_TOKEN: TEST_API_ACCESS_TOKEN,
      STELLAR_CONTRACT_ID: TEST_CONTRACT_ID,
      STELLAR_ASSET_CONTRACT_ID: TEST_ASSET_CONTRACT_ID,
    };

    const migrate = spawnSync(tsxBin, ['src/db/migrate-cli.ts'], {
      cwd: process.cwd(),
      env,
      encoding: 'utf8',
    });
    expect(migrate.status, migrate.stderr).toBe(0);
    new Database(backupPath).close();

    const result = spawnSync(tsxBin, ['src/db/backup-cli.ts', backupPath], {
      cwd: process.cwd(),
      env,
      encoding: 'utf8',
    });
    expect(result.status).toBe(1);
  });
});
