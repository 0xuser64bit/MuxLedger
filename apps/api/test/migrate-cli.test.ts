import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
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

describe('db:migrate CLI', () => {
  it('applies committed migrations to the configured database and is safe to rerun', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'muxledger-migrate-cli-'));
    directories.push(directory);
    const databasePath = path.join(directory, 'cli.db');
    const tsxBin = path.resolve(process.cwd(), '../../node_modules/.bin/tsx');
    const env = {
      ...process.env,
      DATABASE_PATH: databasePath,
      LOG_LEVEL: 'silent',
      API_ACCESS_TOKEN: TEST_API_ACCESS_TOKEN,
      STELLAR_CONTRACT_ID: TEST_CONTRACT_ID,
      STELLAR_ASSET_CONTRACT_ID: TEST_ASSET_CONTRACT_ID,
    };

    const first = spawnSync(tsxBin, ['src/db/migrate-cli.ts'], {
      cwd: process.cwd(),
      env,
      encoding: 'utf8',
    });
    expect(first.status, first.stderr).toBe(0);

    const second = spawnSync(tsxBin, ['src/db/migrate-cli.ts'], {
      cwd: process.cwd(),
      env,
      encoding: 'utf8',
    });
    expect(second.status, second.stderr).toBe(0);

    const database = new Database(databasePath, { readonly: true });
    try {
      const row = database.prepare('SELECT COUNT(*) AS count FROM __drizzle_migrations').get() as {
        count: number;
      };
      expect(row.count).toBe(2);
    } finally {
      database.close();
    }
  });
});
