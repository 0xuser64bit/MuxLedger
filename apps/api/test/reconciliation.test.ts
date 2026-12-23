import { parseUint64 } from '@muxledger/domain';
import type {
  SorobanRpcClient,
  StellarContractEvent,
  StellarEventsPage,
  StellarRpcHealth,
  StellarTransactionResult,
} from '@muxledger/stellar';
import { makeTestSacTransferEvent } from '@muxledger/stellar/testing';
import { afterEach, describe, expect, it } from 'vitest';

import {
  TEST_API_ACCESS_TOKEN,
  TEST_ASSET_CONTRACT_ID,
  TEST_CONTRACT_ID,
  makeTestEnv,
  makeTestRuntime,
  migratedTestDatabase,
  testLogger,
  emptyContractBalance,
} from './helpers.js';
import { buildApp } from '../src/app.js';
import type { DatabaseClient } from '../src/db/client.js';
import { IngestionService } from '../src/modules/ingestion/service.js';

const apps: ReturnType<typeof buildApp>[] = [];
const AUTH_HEADERS = { authorization: `Bearer ${TEST_API_ACCESS_TOKEN}` };
const CREATED_AT = '2026-12-16T12:00:00.000Z';
const MAX_UINT64 = '18446744073709551615';

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

function makeApp(runtime = makeTestRuntime()) {
  const env = makeTestEnv({ LOG_LEVEL: 'debug' });
  const database = migratedTestDatabase();
  const logs: string[] = [];
  const app = buildApp({
    config: env,
    logger: testLogger(env, logs),
    database,
    runtime,
  });
  apps.push(app);
  return { app, database, env, logs };
}

async function createCustomer(app: ReturnType<typeof buildApp>, name = 'Acme') {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/customers',
    headers: AUTH_HEADERS,
    payload: { name },
  });
  expect(response.statusCode).toBe(201);
  return response.json<{ id: string }>();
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
  return response.json<{ id: string; amountMinor: string; assetContractId: string }>();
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

async function getInvoice(app: ReturnType<typeof buildApp>, id: string) {
  const response = await app.inject({
    method: 'GET',
    url: `/v1/invoices/${id}`,
    headers: AUTH_HEADERS,
  });
  expect(response.statusCode).toBe(200);
  return response.json<Record<string, unknown>>();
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
    getContractBalance: emptyContractBalance,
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

describe('reconciliation queries', () => {
  it('derives unpaid, partial, paid, and overpaid balances from verified payments', async () => {
    const { app, database } = makeApp();
    const customer = await createCustomer(app);
    const invoice = await createInvoice(app, customer.id, 'INV-001', '1000');
    const destination = await createDestination(app, { invoiceId: invoice.id });

    expect(await getInvoice(app, invoice.id)).toEqual({
      ...invoice,
      createdAt: CREATED_AT,
      paidAmountMinor: '0',
      outstandingAmountMinor: '1000',
      status: 'unpaid',
    });

    await ingest(database, {
      latestLedger: 100,
      events: [paymentEvent('event-1', 99, 'tx-1', 7n, 400n)],
      transactions: [{ status: 'SUCCESS', txHash: 'tx-1', ledger: 99 }],
    });
    expect(await getInvoice(app, invoice.id)).toMatchObject({
      paidAmountMinor: '400',
      outstandingAmountMinor: '600',
      status: 'partial',
    });

    await ingest(database, {
      latestLedger: 102,
      events: [paymentEvent('event-2', 100, 'tx-2', 7n, 600n)],
      transactions: [{ status: 'SUCCESS', txHash: 'tx-2', ledger: 100 }],
    });
    expect(await getInvoice(app, invoice.id)).toMatchObject({
      paidAmountMinor: '1000',
      outstandingAmountMinor: '0',
      status: 'paid',
    });

    await ingest(database, {
      latestLedger: 104,
      events: [paymentEvent('event-3', 102, 'tx-3', 7n, 1n)],
      transactions: [{ status: 'SUCCESS', txHash: 'tx-3', ledger: 102 }],
    });
    expect(await getInvoice(app, invoice.id)).toMatchObject({
      paidAmountMinor: '1001',
      outstandingAmountMinor: '0',
      status: 'overpaid',
    });

    const listed = await app.inject({
      method: 'GET',
      url: '/v1/invoices',
      headers: AUTH_HEADERS,
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual([
      {
        ...invoice,
        createdAt: CREATED_AT,
        paidAmountMinor: '1001',
        outstandingAmountMinor: '0',
        status: 'overpaid',
      },
    ]);

    const payments = await app.inject({
      method: 'GET',
      url: '/v1/payments',
      headers: AUTH_HEADERS,
    });
    expect(payments.statusCode).toBe(200);
    const rows = payments.json<Record<string, unknown>[]>();
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => [row.eventId, row.amountMinor, row.ledger])).toEqual([
      ['event-1', '400', 99],
      ['event-2', '600', 100],
      ['event-3', '1', 102],
    ]);
    expect(rows[1]).toMatchObject({
      eventId: 'event-2',
      contractId: TEST_CONTRACT_ID,
      assetContractId: TEST_ASSET_CONTRACT_ID,
      muxedId: '7',
      destinationId: destination.id,
      invoiceId: invoice.id,
      customerId: customer.id,
      fromAddress: 'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ',
      txHash: 'tx-2',
      transactionIndex: 1,
      operationIndex: 1,
      eventLedgerClosedAt: '2026-12-16T00:00:00Z',
      ingestedAt: CREATED_AT,
    });
  });

  it('excludes unmatched and customer-only payments from invoice totals while listing attribution', async () => {
    const ids = [parseUint64('7'), parseUint64('8')];
    let index = 0;
    const { app, database } = makeApp(
      makeTestRuntime({ generateMuxedId: () => ids[index++] ?? parseUint64('9') }),
    );
    const customer = await createCustomer(app);
    const invoice = await createInvoice(app, customer.id, 'INV-002', '500');
    const invoiceDestination = await createDestination(app, { invoiceId: invoice.id });
    const customerDestination = await createDestination(app, { customerId: customer.id });

    const result = await ingest(database, {
      latestLedger: 100,
      events: [
        paymentEvent('event-1', 99, 'tx-1', 7n, 200n),
        paymentEvent('event-2', 99, 'tx-2', 8n, 300n),
        paymentEvent('event-3', 99, 'tx-3', 999n, 400n),
      ],
      transactions: [
        { status: 'SUCCESS', txHash: 'tx-1', ledger: 99 },
        { status: 'SUCCESS', txHash: 'tx-2', ledger: 99 },
        { status: 'SUCCESS', txHash: 'tx-3', ledger: 99 },
      ],
    });
    expect(result).toMatchObject({ inserted: 3, unmatched: 1 });

    expect(await getInvoice(app, invoice.id)).toMatchObject({
      paidAmountMinor: '200',
      outstandingAmountMinor: '300',
      status: 'partial',
    });

    const payments = await app.inject({
      method: 'GET',
      url: '/v1/payments',
      headers: AUTH_HEADERS,
    });
    expect(payments.statusCode).toBe(200);
    const rows = payments.json<Record<string, unknown>[]>();
    expect(
      rows.map((row) => [row.eventId, row.destinationId, row.invoiceId, row.customerId]),
    ).toEqual([
      ['event-1', invoiceDestination.id, invoice.id, customer.id],
      ['event-2', customerDestination.id, null, customer.id],
      ['event-3', null, null, null],
    ]);
  });

  it('preserves exact values above Number.MAX_SAFE_INTEGER and uint64 max ids', async () => {
    const { app, database } = makeApp(
      makeTestRuntime({ generateMuxedId: () => parseUint64(MAX_UINT64) }),
    );
    const customer = await createCustomer(app);
    const invoice = await createInvoice(app, customer.id, 'INV-BIG', '9007199254740993');
    await createDestination(app, { invoiceId: invoice.id });

    await ingest(database, {
      latestLedger: 100,
      events: [
        paymentEvent(
          'event-big',
          99,
          'tx-big',
          18_446_744_073_709_551_615n,
          9_007_199_254_740_993n,
        ),
      ],
      transactions: [{ status: 'SUCCESS', txHash: 'tx-big', ledger: 99 }],
    });

    expect(await getInvoice(app, invoice.id)).toEqual({
      id: invoice.id,
      customerId: customer.id,
      reference: 'INV-BIG',
      assetContractId: TEST_ASSET_CONTRACT_ID,
      amountMinor: '9007199254740993',
      paidAmountMinor: '9007199254740993',
      outstandingAmountMinor: '0',
      status: 'paid',
      createdAt: CREATED_AT,
    });
    const payments = (
      await app.inject({ method: 'GET', url: '/v1/payments', headers: AUTH_HEADERS })
    ).json<Record<string, unknown>[]>();
    expect(payments[0]).toMatchObject({
      muxedId: MAX_UINT64,
      amountMinor: '9007199254740993',
    });
  });

  it('handles missing/invalid invoice ids and protects all reconciliation endpoints', async () => {
    const { app } = makeApp();

    const missing = await app.inject({
      method: 'GET',
      url: '/v1/invoices/00000000-0000-4000-8000-000000000099',
      headers: AUTH_HEADERS,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'invoice_not_found' } });

    const invalid = await app.inject({
      method: 'GET',
      url: '/v1/invoices/not-a-uuid',
      headers: AUTH_HEADERS,
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toMatchObject({ error: { code: 'validation_error' } });

    for (const url of ['/v1/invoices', '/v1/payments']) {
      const unauthorized = await app.inject({ method: 'GET', url });
      expect(unauthorized.statusCode).toBe(401);
      expect(unauthorized.json()).toMatchObject({ error: { code: 'unauthorized' } });
    }
  });
});
