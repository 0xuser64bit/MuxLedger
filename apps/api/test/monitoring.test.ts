import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import type { DatabaseClient } from '../src/db/client.js';
import { ingestionCursors } from '../src/db/schema.js';
import { ingestionStreamKey } from '../src/modules/ingestion/stream-key.js';
import {
  TEST_API_ACCESS_TOKEN,
  TEST_ASSET_CONTRACT_ID,
  TEST_CONTRACT_ID,
  TEST_OTHER_ASSET_CONTRACT_ID,
  makeTestEnv,
  migratedTestDatabase,
  testLogger,
} from './helpers.js';

const NOW = new Date('2026-12-16T12:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

let database: DatabaseClient;
let app: ReturnType<typeof buildApp>;

function open(env: Record<string, string> = { INGESTION_ENABLED: 'true' }): void {
  const config = makeTestEnv(env);
  database = migratedTestDatabase();
  app = buildApp({ config, logger: testLogger(config), database, runtime: { now: () => NOW } });
}

function cursor(
  updatedAt: string,
  lastPollStatus: string,
  assetContractId = TEST_ASSET_CONTRACT_ID,
): void {
  database.db
    .insert(ingestionCursors)
    .values({
      streamKey: ingestionStreamKey(assetContractId, TEST_CONTRACT_ID),
      nextLedger: 91,
      latestLedger: 100,
      updatedAt,
      lastPolledAt: minutesAgo(0),
      lastPollStatus,
    })
    .run();
}

const probe = () => app.inject('/health/worker');
const metrics = () =>
  app.inject({ url: '/v1/metrics', headers: { authorization: `Bearer ${TEST_API_ACCESS_TOKEN}` } });

beforeEach(() => open());
afterEach(() => app.close());

describe('GET /health/worker', () => {
  it.each([
    ['ok', 200, minutesAgo(1), 'processed'],
    ['ok', 200, minutesAgo(1), 'failed'],
    ['failing', 503, minutesAgo(3), 'failed'],
    ['stalled', 503, minutesAgo(3), 'idle'],
  ])('answers %s with %i', async (status, code, updatedAt, lastPollStatus) => {
    cursor(updatedAt, lastPollStatus);
    const response = await probe();
    expect(response.statusCode).toBe(code);
    expect(response.json()).toEqual({ status });
  });

  it('waits for a worker that has not read anything yet', async () => {
    expect((await probe()).json()).toEqual({ status: 'starting' });
  });

  it('is content with ingestion that is switched off', async () => {
    await app.close();
    open({});
    const response = await probe();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'disabled' });
  });

  it('allows for a long poll interval', async () => {
    await app.close();
    open({ INGESTION_ENABLED: 'true', INGESTION_POLL_INTERVAL_MS: '300000' });
    cursor(minutesAgo(10), 'processed');
    expect((await probe()).statusCode).toBe(200);
  });
});

describe('with two assets', () => {
  beforeEach(async () => {
    await app.close();
    open({
      INGESTION_ENABLED: 'true',
      STELLAR_MORE_ASSET_CONTRACT_IDS: TEST_OTHER_ASSET_CONTRACT_ID,
    });
    cursor(minutesAgo(1), 'processed');
  });

  it('is only as healthy as the asset that is read worst', async () => {
    expect((await probe()).json()).toEqual({ status: 'starting' });
    cursor(minutesAgo(3), 'failed', TEST_OTHER_ASSET_CONTRACT_ID);
    const response = await probe();
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'failing' });
  });

  it('measures each asset', async () => {
    cursor(minutesAgo(3), 'failed', TEST_OTHER_ASSET_CONTRACT_ID);
    const lines = (await metrics()).body.split('\n');
    for (const [asset, minutes] of [
      [TEST_ASSET_CONTRACT_ID, 1],
      [TEST_OTHER_ASSET_CONTRACT_ID, 3],
    ] as const) {
      expect(lines).toContain(
        `muxledger_ingestion_progress_timestamp_seconds{asset="${asset}"} ${Date.parse(minutesAgo(minutes)) / 1000}`,
      );
      expect(lines).toContain(`muxledger_books_status{asset="${asset}",status="unchecked"} 1`);
    }
  });
});

describe('GET /v1/metrics', () => {
  it('needs the token', async () => {
    expect((await app.inject('/v1/metrics')).statusCode).toBe(401);
  });

  it('reports the worker, the books and the webhooks', async () => {
    cursor(minutesAgo(3), 'failed');
    const response = await metrics();
    expect(response.headers['content-type']).toContain('text/plain; version=0.0.4');
    const lines = response.body.split('\n');
    expect(lines).toEqual(
      expect.arrayContaining([
        '# TYPE muxledger_worker_healthy gauge',
        'muxledger_worker_healthy 0',
        `muxledger_ingestion_lag_ledgers{asset="${TEST_ASSET_CONTRACT_ID}"} 10`,
        `muxledger_ingestion_progress_timestamp_seconds{asset="${TEST_ASSET_CONTRACT_ID}"} ${Date.parse(minutesAgo(3)) / 1000}`,
        `muxledger_books_status{asset="${TEST_ASSET_CONTRACT_ID}",status="unchecked"} 1`,
        `muxledger_books_status{asset="${TEST_ASSET_CONTRACT_ID}",status="mismatch"} 0`,
        'muxledger_webhook_deliveries{status="failed"} 0',
      ]),
    );
    expect(response.body).not.toContain('books_difference_minor');
    // Every line is a comment or `name{labels} number`.
    for (const line of lines.filter((value) => value !== '')) {
      expect(line).toMatch(
        /^(# (HELP|TYPE) muxledger_\w+ .+|muxledger_\w+(\{\w+="\w+"(,\w+="\w+")*\})? -?\d+)$/,
      );
    }
  });

  it('works before the worker has ever run', async () => {
    expect((await metrics()).statusCode).toBe(200);
  });
});
