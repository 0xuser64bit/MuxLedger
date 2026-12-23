import type {
  SorobanRpcClient,
  StellarContractBalance,
  StellarContractEvent,
} from '@muxledger/stellar';
import { paymentRef } from '@muxledger/stellar';
import { makeTestRefundEvent, makeTestSacTransferEvent } from '@muxledger/stellar/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import type { DatabaseClient } from '../src/db/client.js';
import { customers, destinations, invoices } from '../src/db/schema.js';
import type { Books } from '../src/modules/books/service.js';
import { IngestionService } from '../src/modules/ingestion/service.js';
import {
  TEST_API_ACCESS_TOKEN,
  TEST_ASSET_CONTRACT_ID,
  TEST_CONTRACT_ID,
  makeTestEnv,
  migratedTestDatabase,
  testLogger,
} from './helpers.js';

const CUSTOMER_ID = '00000000-0000-4000-8000-000000000001';
const INVOICE_ID = '00000000-0000-4000-8000-000000000002';
const SETTLEMENT = 'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ';
const CREATED_AT = '2026-12-16T12:00:00.000Z';

let database: DatabaseClient;
let app: ReturnType<typeof buildApp>;

/** A chain that answers each scan with the events not yet scanned. */
class FakeChain {
  latestLedger = 100;
  balance: StellarContractBalance | Error = {
    amountMinor: '0',
    lastModifiedLedger: null,
    asOfLedger: 100,
  };
  private readonly events: StellarContractEvent[] = [];

  add(...events: StellarContractEvent[]): void {
    this.events.push(...events);
  }

  readonly rpc: SorobanRpcClient = {
    getHealth: async () => ({
      status: 'healthy',
      latestLedger: this.latestLedger,
      oldestLedger: 1,
      ledgerRetentionWindow: 120_960,
    }),
    getEvents: async (request) => ({
      events: this.events.filter(
        (event) => 'startLedger' in request && event.ledger >= request.startLedger,
      ),
      cursor: 'cursor',
      latestLedger: this.latestLedger,
      oldestLedger: 1,
    }),
    getTransaction: async (txHash) => ({
      status: 'SUCCESS',
      txHash,
      ledger: this.events.find((event) => event.txHash === txHash)?.ledger ?? null,
    }),
    getContractBalance: async () => {
      if (this.balance instanceof Error) {
        throw this.balance;
      }
      return this.balance;
    },
  };
}

function payment(id: string, amount: bigint, ledger: number, muxedId = 42n): StellarContractEvent {
  return makeTestSacTransferEvent({ id, txHash: `tx-${id}`, amount, ledger, muxedId });
}

function outgoing(id: string, amount: bigint, ledger: number, txHash = `tx-${id}`) {
  return makeTestSacTransferEvent({
    id,
    txHash,
    amount,
    ledger,
    muxedId: null,
    fromAddress: TEST_CONTRACT_ID,
    destinationContractId: SETTLEMENT,
  });
}

function ingestion(chain: FakeChain, webhooksEnabled = false): IngestionService {
  return new IngestionService({
    database,
    rpc: chain.rpc,
    logger: testLogger(makeTestEnv()),
    contractId: TEST_CONTRACT_ID,
    assetContractId: TEST_ASSET_CONTRACT_ID,
    confirmationLag: 0,
    startLedger: 10,
    webhooksEnabled,
  });
}

async function get<T>(path: string): Promise<T> {
  const response = await app.inject({
    url: `/v1${path}`,
    headers: { authorization: `Bearer ${TEST_API_ACCESS_TOKEN}` },
  });
  expect(response.statusCode).toBe(200);
  return response.json<T>();
}

function queuedEvents(): { type: string; data: Record<string, unknown> }[] {
  const rows = database.sqlite
    .prepare('SELECT payload FROM webhook_deliveries ORDER BY rowid')
    .all() as { payload: string }[];
  return rows.map((row) => JSON.parse(row.payload) as { type: string; data: never });
}

beforeEach(() => {
  database = migratedTestDatabase();
  app = buildApp({ config: makeTestEnv(), logger: testLogger(makeTestEnv()), database });
  database.db
    .insert(customers)
    .values({ id: CUSTOMER_ID, name: 'Acme', externalRef: 'crm-1', createdAt: CREATED_AT })
    .run();
  database.db
    .insert(invoices)
    .values({
      id: INVOICE_ID,
      customerId: CUSTOMER_ID,
      reference: 'INV-1',
      assetContractId: TEST_ASSET_CONTRACT_ID,
      amountMinor: '100',
      createdAt: CREATED_AT,
    })
    .run();
  database.db
    .insert(destinations)
    .values({
      id: '00000000-0000-4000-8000-000000000003',
      contractId: TEST_CONTRACT_ID,
      muxedId: '42',
      address: 'W-TEST',
      customerId: CUSTOMER_ID,
      invoiceId: INVOICE_ID,
      createdAt: CREATED_AT,
    })
    .run();
});

afterEach(async () => {
  await app.close();
});

describe('books', () => {
  it('explains the on-chain balance with every kind of movement', async () => {
    const chain = new FakeChain();
    chain.add(
      payment('p1', 130n, 20),
      payment('p2', 40n, 21, 7n),
      makeTestSacTransferEvent({
        id: 'd1',
        txHash: 'tx-d1',
        amount: 5n,
        ledger: 22,
        muxedId: null,
      }),
      outgoing('s1', 100n, 23),
      outgoing('r1', 30n, 24),
      makeTestRefundEvent({
        id: 'r1-event',
        paymentEventId: 'p1',
        amount: 30n,
        ledger: 24,
        txHash: 'tx-r1',
      }),
    );
    chain.balance = { amountMinor: '45', lastModifiedLedger: 24, asOfLedger: 100 };

    await ingestion(chain).pollOnce();

    const books = await get<Books>('/books');
    expect(books).toMatchObject({
      status: 'balanced',
      differenceMinor: '0',
      verifiedThroughLedger: 100,
      ledger: {
        paymentsMinor: '170',
        untaggedDepositsMinor: '5',
        settledMinor: '100',
        refundedMinor: '30',
        expectedBalanceMinor: '45',
      },
    });
    expect(books.movements.map((movement) => movement.kind)).toEqual([
      'refund',
      'settlement',
      'untagged_deposit',
    ]);
  });

  it('reports a mismatch with its exact size', async () => {
    const chain = new FakeChain();
    chain.add(payment('p1', 100n, 20));
    chain.balance = { amountMinor: '99', lastModifiedLedger: 20, asOfLedger: 100 };
    await ingestion(chain).pollOnce();
    expect(await get('/books')).toMatchObject({ status: 'mismatch', differenceMinor: '-1' });
  });

  it('gives no verdict while a balance change has not been scanned yet', async () => {
    const chain = new FakeChain();
    chain.balance = { amountMinor: '100', lastModifiedLedger: 101, asOfLedger: 101 };
    await ingestion(chain).pollOnce();
    expect(await get('/books')).toMatchObject({ status: 'catching_up' });
  });

  it.each([
    ['the balance read fails', new Error('rpc down')],
    [
      'the RPC node is behind the scan',
      { amountMinor: '100', lastModifiedLedger: 20, asOfLedger: 100 },
    ],
  ])('drops the old balance when %s', async (_label, balance) => {
    const chain = new FakeChain();
    chain.add(payment('p1', 100n, 20));
    chain.balance = { amountMinor: '100', lastModifiedLedger: 20, asOfLedger: 100 };
    const service = ingestion(chain);
    await service.pollOnce();
    expect(await get('/books')).toMatchObject({ status: 'balanced' });

    chain.latestLedger = 110;
    chain.add(payment('p2', 1n, 105));
    chain.balance = balance;
    await service.pollOnce();
    expect(await get('/books')).toMatchObject({ status: 'unchecked', chain: null });
  });

  it('keeps ingesting past a zero-value transfer', async () => {
    const chain = new FakeChain();
    chain.add(payment('zero', 0n, 20), payment('p1', 100n, 21));
    await ingestion(chain).pollOnce();
    expect(await get('/books')).toMatchObject({ ledger: { paymentsMinor: '100' } });
  });
});

describe('refunds', () => {
  it('reduce what an invoice has received', async () => {
    const chain = new FakeChain();
    chain.add(payment('p1', 130n, 20));
    const service = ingestion(chain);
    await service.pollOnce();
    expect(await get(`/invoices/${INVOICE_ID}`)).toMatchObject({ status: 'overpaid' });

    chain.latestLedger = 110;
    chain.add(
      makeTestRefundEvent({ paymentEventId: 'p1', amount: 30n, ledger: 105, txHash: 'tx-r1' }),
    );
    await service.pollOnce();

    const expected = { status: 'paid', paidAmountMinor: '100', outstandingAmountMinor: '0' };
    expect(await get(`/invoices/${INVOICE_ID}`)).toMatchObject(expected);
    expect(await get('/invoices')).toMatchObject([expected]);
    expect(await get('/operator/invoices')).toMatchObject({ items: [expected] });
    expect(await get('/operator/customers')).toMatchObject({
      items: [{ receivedAmountMinor: '100' }],
    });
    // The payment itself keeps its on-chain amount and says what went back.
    expect(await get(`/payments?invoiceId=${INVOICE_ID}`)).toMatchObject([
      { amountMinor: '130', refundedAmountMinor: '30', paymentRef: paymentRef('p1') },
    ]);
  });
});

describe('webhook events', () => {
  it('announce each payment, and an invoice only when it becomes paid', async () => {
    const chain = new FakeChain();
    chain.add(payment('p1', 60n, 20), payment('p2', 40n, 21), payment('p3', 1n, 22));
    const service = ingestion(chain, true);
    await service.pollOnce();

    const events = queuedEvents();
    expect(events.map((event) => event.type)).toEqual([
      'payment.received',
      'payment.received',
      'invoice.paid',
      'payment.received',
    ]);
    expect(events[2]?.data).toMatchObject({
      reference: 'INV-1',
      customerExternalRef: 'crm-1',
      paidAmountMinor: '100',
    });

    // Scanning the same ledgers again must not announce anything twice.
    database.sqlite.prepare('UPDATE ingestion_cursors SET next_ledger = 10').run();
    await service.pollOnce();
    expect(queuedEvents()).toHaveLength(4);
  });

  it('name the refunded payment', async () => {
    const chain = new FakeChain();
    chain.add(payment('p1', 60n, 20), makeTestRefundEvent({ paymentEventId: 'p1', ledger: 21 }));
    await ingestion(chain, true).pollOnce();
    expect(queuedEvents().at(-1)).toMatchObject({
      type: 'payment.refunded',
      data: { paymentEventId: 'p1' },
    });
  });
});

describe('checkout', () => {
  it('shows a payer the amount, address, and payments but not the customer', async () => {
    const chain = new FakeChain();
    chain.add(payment('p1', 60n, 20));
    await ingestion(chain).pollOnce();

    const checkout = await get<Record<string, unknown>>(`/checkout/${INVOICE_ID}`);
    expect(checkout).toMatchObject({
      reference: 'INV-1',
      address: 'W-TEST',
      status: 'partial',
      outstandingAmountMinor: '40',
      payments: [{ txHash: 'tx-p1', amountMinor: '60' }],
    });
    expect(JSON.stringify(checkout)).not.toMatch(/Acme|crm-1|customerId/);
  });

  it('is unavailable until the invoice has an address', async () => {
    database.db.delete(destinations).run();
    const response = await app.inject({
      url: `/v1/checkout/${INVOICE_ID}`,
      headers: { authorization: `Bearer ${TEST_API_ACCESS_TOKEN}` },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'checkout_unavailable' } });
  });
});
