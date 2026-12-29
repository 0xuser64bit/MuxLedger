import { parseUint64 } from '@muxledger/domain';
import {
  StellarRpcError,
  type SorobanRpcClient,
  type StellarContractEvent,
  type StellarEventsPage,
  type StellarRpcHealth,
  type StellarTransactionResult,
} from '@muxledger/stellar';
import { makeTestSacTransferEvent } from '@muxledger/stellar/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import type { DatabaseClient } from '../src/db/client.js';
import { IngestionService } from '../src/modules/ingestion/service.js';
import {
  TEST_API_ACCESS_TOKEN,
  TEST_ASSET_CONTRACT_ID,
  TEST_CONTRACT_ID,
  makeTestEnv,
  makeTestRuntime,
  migratedTestDatabase,
  testLogger,
  emptyTreasury,
} from './helpers.js';

const apps: ReturnType<typeof buildApp>[] = [];
const AUTH_HEADERS = { authorization: `Bearer ${TEST_API_ACCESS_TOKEN}` };
const CREATED_AT = '2026-12-16T12:00:00.000Z';
const STREAM_KEY = `testnet:${TEST_ASSET_CONTRACT_ID}:${TEST_CONTRACT_ID}`;

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

function makeApp(options: { ingestionEnabled?: boolean } = {}) {
  const env = makeTestEnv({
    ...(options.ingestionEnabled === undefined
      ? {}
      : { INGESTION_ENABLED: options.ingestionEnabled ? 'true' : 'false' }),
    INGESTION_POLL_INTERVAL_MS: '5000',
    INGESTION_CONFIRMATION_LAG: '1',
  });
  const database = migratedTestDatabase();
  let nextMuxedId = 7;
  const app = buildApp({
    config: env,
    logger: testLogger(env),
    database,
    runtime: makeTestRuntime({
      generateMuxedId: () => parseUint64(String(nextMuxedId++)),
    }),
  });
  apps.push(app);
  return { app, database, env };
}

async function createCustomer(app: ReturnType<typeof buildApp>, name: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/customers',
    headers: AUTH_HEADERS,
    payload: { name },
  });
  expect(response.statusCode).toBe(201);
  return response.json<{
    id: string;
    name: string;
    externalRef: string | null;
    createdAt: string;
  }>();
}

async function createInvoice(
  app: ReturnType<typeof buildApp>,
  customerId: string,
  reference: string,
  amountMinor: string,
) {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/invoices',
    headers: AUTH_HEADERS,
    payload: { customerId, reference, amountMinor },
  });
  expect(response.statusCode).toBe(201);
  return response.json<{ id: string }>();
}

async function createDestination(
  app: ReturnType<typeof buildApp>,
  payload: { customerId?: string; invoiceId?: string },
) {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/destinations',
    headers: AUTH_HEADERS,
    payload,
  });
  expect(response.statusCode).toBe(201);
  return response.json<{ id: string; muxedId: string; address: string }>();
}

function paymentEvent(
  id: string,
  ledger: number,
  txHash: string,
  muxedId: bigint,
  amount: bigint,
): StellarContractEvent {
  return makeTestSacTransferEvent({
    id,
    ledger,
    txHash,
    muxedId,
    amount,
    assetContractId: TEST_ASSET_CONTRACT_ID,
    destinationContractId: TEST_CONTRACT_ID,
  });
}

interface IngestOptions {
  readonly latestLedger?: number;
  readonly oldestLedger?: number;
  readonly events: StellarContractEvent[];
  readonly transactions: StellarTransactionResult[];
}

async function ingest(database: DatabaseClient, options: IngestOptions) {
  const health: StellarRpcHealth = {
    status: 'healthy',
    latestLedger: options.latestLedger ?? 101,
    oldestLedger: options.oldestLedger ?? 50,
    ledgerRetentionWindow: 120_960,
  };
  const page: StellarEventsPage = {
    events: options.events,
    completeThroughLedger: health.latestLedger,
    latestLedger: health.latestLedger,
    oldestLedger: health.oldestLedger,
  };
  const transactions = new Map(
    options.transactions.map((transaction) => [transaction.txHash.toLowerCase(), transaction]),
  );
  const rpc: SorobanRpcClient = {
    getTreasury: emptyTreasury,
    async getHealth() {
      return health;
    },
    async getEvents() {
      return page;
    },
    async getTransaction(txHash: string) {
      return (
        transactions.get(txHash.toLowerCase()) ?? {
          status: 'NOT_FOUND',
          txHash,
          ledger: null,
        }
      );
    },
  };
  const env = makeTestEnv({ LOG_LEVEL: 'debug' });
  const service = new IngestionService({
    database,
    rpc,
    logger: testLogger(env),
    contractId: TEST_CONTRACT_ID,
    assetContractId: TEST_ASSET_CONTRACT_ID,
    confirmationLag: 1,
    startLedger: 99,
    now: () => new Date(CREATED_AT),
  });
  return service.pollOnce();
}

describe('operator listing endpoints', () => {
  it('requires bearer auth for lists, filters, and status', async () => {
    const { app } = makeApp();
    for (const url of [
      '/v1/customers',
      '/v1/destinations',
      '/v1/status',
      '/v1/payments?unmatched=true',
    ]) {
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(401);
      expect(response.headers['www-authenticate']).toBe('Bearer');
    }
  });

  it('lists customers in creation order', async () => {
    const { app } = makeApp();
    const first = await createCustomer(app, 'Acme');
    const second = await createCustomer(app, 'Globex');

    const response = await app.inject({
      method: 'GET',
      url: '/v1/customers',
      headers: AUTH_HEADERS,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([first, second]);
  });

  it('lists destinations and filters by customer or invoice', async () => {
    const app = makeApp().app;
    const customer = await createCustomer(app, 'Acme');
    const other = await createCustomer(app, 'Globex');
    const invoice = await createInvoice(app, customer.id, 'INV-001', '1000');
    const invoiceDestination = await createDestination(app, { invoiceId: invoice.id });
    const customerDestination = await createDestination(app, { customerId: customer.id });
    const otherDestination = await createDestination(app, { customerId: other.id });

    const all = await app.inject({
      method: 'GET',
      url: '/v1/destinations',
      headers: AUTH_HEADERS,
    });
    expect(all.statusCode).toBe(200);
    expect(all.json()).toEqual([invoiceDestination, customerDestination, otherDestination]);

    const byInvoice = await app.inject({
      method: 'GET',
      url: `/v1/destinations?invoiceId=${invoice.id}`,
      headers: AUTH_HEADERS,
    });
    expect(byInvoice.json()).toEqual([invoiceDestination]);

    const byCustomer = await app.inject({
      method: 'GET',
      url: `/v1/destinations?customerId=${customer.id}`,
      headers: AUTH_HEADERS,
    });
    expect(byCustomer.json()).toEqual([invoiceDestination, customerDestination]);

    const both = await app.inject({
      method: 'GET',
      url: `/v1/destinations?customerId=${other.id}&invoiceId=${invoice.id}`,
      headers: AUTH_HEADERS,
    });
    expect(both.json()).toEqual([]);

    for (const bad of ['?customerId=nope', '?invoiceId=123', '?customerId=nope&invoiceId=123']) {
      const invalid = await app.inject({
        method: 'GET',
        url: `/v1/destinations${bad}`,
        headers: AUTH_HEADERS,
      });
      expect(invalid.statusCode).toBe(400);
      expect(invalid.json()).toMatchObject({ error: { code: 'validation_error' } });
    }
  });

  it('filters and pages payments while preserving exact strings', async () => {
    const { app, database } = makeApp();
    const customer = await createCustomer(app, 'Acme');
    const invoice = await createInvoice(app, customer.id, 'INV-001', '500');
    const invoiceDestination = await createDestination(app, { invoiceId: invoice.id });
    const customerDestination = await createDestination(app, { customerId: customer.id });

    await ingest(database, {
      latestLedger: 100,
      events: [
        paymentEvent('event-1', 99, 'tx-1', 7n, 200n),
        paymentEvent('event-2', 99, 'tx-2', 7n, 100n),
        paymentEvent('event-3', 99, 'tx-3', 8n, 50n),
        paymentEvent('event-4', 99, 'tx-4', 999n, 1n),
      ],
      transactions: [
        { status: 'SUCCESS', txHash: 'tx-1', ledger: 99 },
        { status: 'SUCCESS', txHash: 'tx-2', ledger: 99 },
        { status: 'SUCCESS', txHash: 'tx-3', ledger: 99 },
        { status: 'SUCCESS', txHash: 'tx-4', ledger: 99 },
      ],
    });

    const get = async (query: string) => {
      const response = await app.inject({
        method: 'GET',
        url: `/v1/payments${query}`,
        headers: AUTH_HEADERS,
      });
      return response;
    };

    expect((await get('')).json<{ eventId: string }[]>().map((row) => row.eventId)).toEqual([
      'event-1',
      'event-2',
      'event-3',
      'event-4',
    ]);
    expect(
      (await get(`?invoiceId=${invoice.id}`)).json<{ eventId: string }[]>().map((r) => r.eventId),
    ).toEqual(['event-1', 'event-2']);
    expect(
      (await get(`?customerId=${customer.id}`)).json<{ eventId: string }[]>().map((r) => r.eventId),
    ).toEqual(['event-1', 'event-2', 'event-3']);
    expect(
      (await get(`?destinationId=${customerDestination.id}`))
        .json<{ eventId: string }[]>()
        .map((r) => r.eventId),
    ).toEqual(['event-3']);
    expect(
      (await get(`?destinationId=${invoiceDestination.id}&unmatched=false`))
        .json<{ eventId: string }[]>()
        .map((r) => r.eventId),
    ).toEqual(['event-1', 'event-2']);
    expect(
      (await get('?unmatched=true')).json<{ eventId: string }[]>().map((r) => r.eventId),
    ).toEqual(['event-4']);

    const paged = await get('?limit=2&offset=1');
    expect(paged.statusCode).toBe(200);
    expect(paged.json<{ eventId: string }[]>().map((r) => r.eventId)).toEqual([
      'event-2',
      'event-3',
    ]);
    expect((await get('?limit=1&offset=3')).json<{ eventId: string }[]>()).toHaveLength(1);

    for (const bad of [
      '?invoiceId=nope',
      '?unmatched=yes',
      '?offset=1',
      '?limit=0',
      '?limit=1001',
      '?limit=1&offset=-1',
    ]) {
      const response = await get(bad);
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'validation_error' } });
    }
  });
});

describe('operator status endpoint', () => {
  it('reports configured scope and empty cursor before ingestion runs', async () => {
    const { app } = makeApp({ ingestionEnabled: true });
    const response = await app.inject({
      method: 'GET',
      url: '/v1/status',
      headers: AUTH_HEADERS,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      network: 'testnet',
      contractId: TEST_CONTRACT_ID,
      assetContractId: TEST_ASSET_CONTRACT_ID,
      rpcUrl: 'http://127.0.0.1:8000/rpc',
      ingestion: {
        enabled: true,
        pollIntervalMs: 5000,
        confirmationLag: 1,
        streamKey: STREAM_KEY,
        cursor: null,
        streams: [{ assetContractId: TEST_ASSET_CONTRACT_ID, streamKey: STREAM_KEY, cursor: null }],
      },
    });
  });

  it('persists failed pre-cursor telemetry for operator visibility', async () => {
    const { app, database } = makeApp({ ingestionEnabled: true });
    const env = makeTestEnv({ LOG_LEVEL: 'silent' });
    const failingHealthRpc: SorobanRpcClient = {
      getTreasury: emptyTreasury,
      async getHealth() {
        throw new StellarRpcError('getHealth');
      },
      async getEvents() {
        throw new Error('must not be called');
      },
      async getTransaction() {
        throw new Error('must not be called');
      },
    };
    const service = new IngestionService({
      database,
      rpc: failingHealthRpc,
      logger: testLogger(env),
      contractId: TEST_CONTRACT_ID,
      assetContractId: TEST_ASSET_CONTRACT_ID,
      confirmationLag: 1,
      now: () => new Date('2026-12-16T12:04:00.000Z'),
    });

    await expect(service.pollOnce()).rejects.toBeInstanceOf(StellarRpcError);

    const response = await app.inject({
      method: 'GET',
      url: '/v1/status',
      headers: AUTH_HEADERS,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      ingestion: {
        cursor: {
          streamKey: STREAM_KEY,
          nextLedger: null,
          updatedAt: '2026-12-16T12:04:00.000Z',
          lastPolledAt: '2026-12-16T12:04:00.000Z',
          lastStatus: 'failed',
          lastErrorCode: 'STELLAR_RPC_ERROR',
          latestLedger: null,
          oldestLedger: null,
        },
      },
    });
  });

  it('exposes processed and failure telemetry without exposing error messages', async () => {
    const { app, database } = makeApp({ ingestionEnabled: true });
    await ingest(database, {
      latestLedger: 100,
      events: [],
      transactions: [],
    });

    const afterProcess = await app.inject({
      method: 'GET',
      url: '/v1/status',
      headers: AUTH_HEADERS,
    });
    expect(afterProcess.statusCode).toBe(200);
    expect(afterProcess.json()).toMatchObject({
      ingestion: {
        enabled: true,
        cursor: {
          streamKey: STREAM_KEY,
          nextLedger: 100,
          updatedAt: CREATED_AT,
          lastPolledAt: CREATED_AT,
          lastStatus: 'processed',
          lastErrorCode: null,
          latestLedger: 100,
          oldestLedger: 50,
        },
      },
    });

    const env = makeTestEnv({ LOG_LEVEL: 'silent' });
    const failingRpc: SorobanRpcClient = {
      getTreasury: emptyTreasury,
      async getHealth() {
        return {
          status: 'healthy',
          latestLedger: 102,
          oldestLedger: 50,
          ledgerRetentionWindow: 120_960,
        };
      },
      async getEvents() {
        throw new Error('raw rpc failure detail that must not be persisted');
      },
      async getTransaction() {
        return { status: 'NOT_FOUND', txHash: 'tx', ledger: null };
      },
    };
    const service = new IngestionService({
      database,
      rpc: failingRpc,
      logger: testLogger(env),
      contractId: TEST_CONTRACT_ID,
      assetContractId: TEST_ASSET_CONTRACT_ID,
      confirmationLag: 1,
      now: () => new Date('2026-12-16T12:01:00.000Z'),
    });
    await expect(service.pollOnce()).rejects.toThrow();

    const afterFailure = await app.inject({
      method: 'GET',
      url: '/v1/status',
      headers: AUTH_HEADERS,
    });
    const body = afterFailure.json<Record<string, unknown>>();
    expect(body).toMatchObject({
      ingestion: {
        cursor: {
          nextLedger: 100,
          lastPolledAt: '2026-12-16T12:01:00.000Z',
          lastStatus: 'failed',
          lastErrorCode: 'INGESTION_UNEXPECTED_ERROR',
          latestLedger: 102,
          oldestLedger: 50,
        },
      },
    });
    expect(JSON.stringify(body)).not.toContain('raw rpc failure');
  });

  it('reports stable telemetry codes for RPC and retention-gap failures', async () => {
    const { app, database } = makeApp({ ingestionEnabled: true });
    await ingest(database, { latestLedger: 100, events: [], transactions: [] });

    const env = makeTestEnv({ LOG_LEVEL: 'silent' });
    const rpcFailure: SorobanRpcClient = {
      getTreasury: emptyTreasury,
      async getHealth() {
        throw new StellarRpcError('getHealth');
      },
      async getEvents() {
        throw new StellarRpcError('getEvents');
      },
      async getTransaction() {
        throw new StellarRpcError('getTransaction');
      },
    };
    const rpcService = new IngestionService({
      database,
      rpc: rpcFailure,
      logger: testLogger(env),
      contractId: TEST_CONTRACT_ID,
      assetContractId: TEST_ASSET_CONTRACT_ID,
      confirmationLag: 1,
      now: () => new Date('2026-12-16T12:02:00.000Z'),
    });
    await expect(rpcService.pollOnce()).rejects.toThrow();

    const statusAfterRpcFailure = await app.inject({
      method: 'GET',
      url: '/v1/status',
      headers: AUTH_HEADERS,
    });
    expect(statusAfterRpcFailure.json()).toMatchObject({
      ingestion: {
        cursor: {
          nextLedger: 100,
          lastStatus: 'failed',
          lastErrorCode: 'STELLAR_RPC_ERROR',
          latestLedger: 100,
        },
      },
    });

    const gapRpc: SorobanRpcClient = {
      getTreasury: emptyTreasury,
      async getHealth() {
        return {
          status: 'healthy',
          latestLedger: 500,
          oldestLedger: 400,
          ledgerRetentionWindow: 120_960,
        };
      },
      async getEvents() {
        throw new Error('must not be called');
      },
      async getTransaction() {
        throw new Error('must not be called');
      },
    };
    const gapService = new IngestionService({
      database,
      rpc: gapRpc,
      logger: testLogger(env),
      contractId: TEST_CONTRACT_ID,
      assetContractId: TEST_ASSET_CONTRACT_ID,
      confirmationLag: 1,
      now: () => new Date('2026-12-16T12:03:00.000Z'),
    });
    await expect(gapService.pollOnce()).rejects.toMatchObject({
      code: 'INGESTION_RETENTION_GAP',
    });

    const statusAfterGap = await app.inject({
      method: 'GET',
      url: '/v1/status',
      headers: AUTH_HEADERS,
    });
    expect(statusAfterGap.json()).toMatchObject({
      ingestion: {
        cursor: {
          nextLedger: 100,
          lastStatus: 'failed',
          lastErrorCode: 'INGESTION_RETENTION_GAP',
          latestLedger: 500,
          oldestLedger: 400,
        },
      },
    });
  });

  it('records idle polls when the confirmation lag outruns the cursor', async () => {
    const { app, database } = makeApp({ ingestionEnabled: true });
    const env = makeTestEnv({ LOG_LEVEL: 'silent' });
    const rpc: SorobanRpcClient = {
      getTreasury: emptyTreasury,
      async getHealth() {
        return {
          status: 'healthy',
          latestLedger: 100,
          oldestLedger: 50,
          ledgerRetentionWindow: 120_960,
        };
      },
      async getEvents() {
        throw new Error('must not be called while idle');
      },
      async getTransaction() {
        throw new Error('must not be called while idle');
      },
    };
    const service = new IngestionService({
      database,
      rpc,
      logger: testLogger(env),
      contractId: TEST_CONTRACT_ID,
      assetContractId: TEST_ASSET_CONTRACT_ID,
      confirmationLag: 1,
      now: () => new Date(CREATED_AT),
    });

    await expect(service.pollOnce()).resolves.toEqual({
      status: 'idle',
      nextLedger: 100,
      latestLedger: 100,
    });

    const response = await app.inject({
      method: 'GET',
      url: '/v1/status',
      headers: AUTH_HEADERS,
    });
    expect(response.json()).toMatchObject({
      ingestion: {
        cursor: {
          nextLedger: 100,
          updatedAt: CREATED_AT,
          lastPolledAt: CREATED_AT,
          lastStatus: 'idle',
          lastErrorCode: null,
          latestLedger: 100,
          oldestLedger: 50,
        },
      },
    });
  });
});

describe('paging through a whole list', () => {
  it('returns every record once, in the order of the full list', async () => {
    const { app } = makeApp();
    const get = async (url: string) => app.inject({ url: `/v1${url}`, headers: AUTH_HEADERS });
    for (const number of [1, 2, 3]) {
      const customer = await createCustomer(app, `Customer ${number}`);
      const invoice = await createInvoice(app, customer.id, `INV-${number}`, '100');
      await createDestination(app, { invoiceId: invoice.id });
    }

    for (const path of ['/customers', '/invoices', '/destinations']) {
      const all = (await get(path)).json<unknown[]>();
      expect(all).toHaveLength(3);
      const pages = await Promise.all([get(`${path}?limit=2`), get(`${path}?limit=2&offset=2`)]);
      expect(pages.flatMap((page) => page.json<unknown[]>())).toEqual(all);
      for (const bad of ['offset=1', 'limit=0', 'limit=1001', 'limit=1&offset=-1']) {
        expect((await get(`${path}?${bad}`)).statusCode, `${path}?${bad}`).toBe(400);
      }
    }
  });
});
