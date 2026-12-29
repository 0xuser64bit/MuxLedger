import path from 'node:path';

import { parseUint64, type Uint64String } from '@muxledger/domain';
import type { StellarTreasury } from '@muxledger/stellar';

import { loadEnv, type Env } from '../src/config/env.js';
import { createDatabase, type DatabaseClient } from '../src/db/client.js';
import { resolveMigrationsFolder, runMigrations } from '../src/db/migrate.js';
import { createLogger, type Logger } from '../src/lib/logger.js';
import type { ProductRuntime } from '../src/routes/v1.js';

export const TEST_API_ACCESS_TOKEN = 'test-token-0123456789abcdefghijklmnopqrstuvwxyz';

export const TEST_CONTRACT_ID = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM';

export const TEST_ASSET_CONTRACT_ID = 'CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526';

/** Circle's USDC on testnet, as a second asset next to the first. */
export const TEST_OTHER_ASSET_CONTRACT_ID =
  'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';

export const TEST_ENV_SOURCE = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_PATH: ':memory:',
  API_ACCESS_TOKEN: TEST_API_ACCESS_TOKEN,
  STELLAR_NETWORK: 'testnet',
  STELLAR_RPC_URL: 'http://127.0.0.1:8000/rpc',
  STELLAR_CONTRACT_ID: TEST_CONTRACT_ID,
  STELLAR_ASSET_CONTRACT_ID: TEST_ASSET_CONTRACT_ID,
} as const;

export function makeTestEnv(overrides: Readonly<Record<string, string | undefined>> = {}): Env {
  return loadEnv({ ...TEST_ENV_SOURCE, ...overrides });
}

export function migratedTestDatabase(): DatabaseClient {
  const database = createDatabase({ path: ':memory:' });
  runMigrations(database, resolveMigrationsFolder(path.join(process.cwd(), 'src', 'db')));
  return database;
}

export function testLogger(env: Pick<Env, 'NODE_ENV' | 'LOG_LEVEL'>, lines?: string[]): Logger {
  return createLogger(env, {
    write(message: string): void {
      lines?.push(message);
    },
  });
}

export function makeTestRuntime(overrides: Partial<ProductRuntime> = {}): ProductRuntime {
  let sequence = 0;

  return {
    newId: () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`,
    now: () => new Date('2026-12-16T12:00:00.000Z'),
    generateMuxedId: () => parseUint64('7') as Uint64String,
    ...overrides,
  };
}

/** Fake RPC answer for a treasury that never held the asset. */
export async function emptyTreasury(): Promise<StellarTreasury> {
  return { balanceMinor: '0', lastModifiedLedger: null, asOfLedger: 4_294_967_295, terms: null };
}
