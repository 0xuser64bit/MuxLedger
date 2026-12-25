import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { afterEach, describe, expect, it } from 'vitest';

import { createDatabase } from '../src/db/client.js';
import { resolveMigrationsFolder, runMigrations } from '../src/db/migrate.js';
import { TEST_API_ACCESS_TOKEN, TEST_ASSET_CONTRACT_ID, TEST_CONTRACT_ID } from './helpers.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('worker entry point', () => {
  it('stays alive after startup and shuts down cleanly on SIGTERM', async () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'muxledger-worker-main-'));
    directories.push(directory);
    const tsxBin = path.resolve(process.cwd(), '../../node_modules/.bin/tsx');
    const database = createDatabase({ path: path.join(directory, 'worker.db') });
    runMigrations(database, resolveMigrationsFolder(path.join(process.cwd(), 'src', 'db')));
    database.close();
    const child = spawn(tsxBin, ['src/worker/main.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'test',
        DATABASE_PATH: path.join(directory, 'worker.db'),
        LOG_LEVEL: 'info',
        API_ACCESS_TOKEN: TEST_API_ACCESS_TOKEN,
        STELLAR_NETWORK: 'testnet',
        STELLAR_RPC_URL: 'http://127.0.0.1:8000/rpc',
        STELLAR_CONTRACT_ID: TEST_CONTRACT_ID,
        STELLAR_ASSET_CONTRACT_ID: TEST_ASSET_CONTRACT_ID,
        INGESTION_ENABLED: 'false',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    const exitPromise = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
      (resolve, reject) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          reject(new Error(`worker did not exit in time\nstdout: ${stdout}\nstderr: ${stderr}`));
        }, 8000);

        child.once('error', (error) => {
          clearTimeout(timer);
          reject(error);
        });
        child.once('exit', (code, signal) => {
          clearTimeout(timer);
          resolve({ code, signal });
        });
      },
    );

    const started = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`worker did not start in time\nstdout: ${stdout}\nstderr: ${stderr}`));
      }, 8000);

      const onData = (chunk: Buffer): void => {
        stdout += chunk.toString('utf8');
        if (stdout.includes('"msg":"worker.started"')) {
          clearTimeout(timer);
          resolve();
        }
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
      });
    });

    try {
      await started;
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(child.exitCode).toBeNull();
      child.kill('SIGTERM');
      const result = await exitPromise;

      expect(result.code).toBe(0);
      expect(result.signal).toBeNull();
      expect(stdout).toContain('"msg":"worker.started"');
      expect(stdout).toContain('"msg":"worker.stopping"');
      expect(stdout).toContain('"msg":"worker.stopped"');
      expect(stderr).toBe('');
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
      }
    }
  }, 15000);

  it.each(['src/server.ts', 'src/worker/main.ts'])(
    '%s refuses to run on a database without its tables',
    (entry) => {
      const directory = mkdtempSync(path.join(tmpdir(), 'muxledger-unmigrated-'));
      directories.push(directory);
      const result = spawnSync(
        path.resolve(process.cwd(), '../../node_modules/.bin/tsx'),
        [entry],
        {
          cwd: process.cwd(),
          env: {
            ...process.env,
            DATABASE_PATH: path.join(directory, 'empty.db'),
            LOG_LEVEL: 'info',
            API_ACCESS_TOKEN: TEST_API_ACCESS_TOKEN,
            STELLAR_CONTRACT_ID: TEST_CONTRACT_ID,
            STELLAR_ASSET_CONTRACT_ID: TEST_ASSET_CONTRACT_ID,
          },
          encoding: 'utf8',
          timeout: 8000,
        },
      );
      expect(result.status).toBe(1);
      expect(result.stdout).toContain('database_not_migrated');
      expect(result.stdout).toContain('db:migrate');
    },
    15000,
  );
});
