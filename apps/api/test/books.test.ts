import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { SorobanRpcClient, StellarTreasury, StellarContractEvent } from '@muxledger/stellar';
import { paymentRef } from '@muxledger/stellar';
import { makeTestRefundEvent, makeTestSacTransferEvent } from '@muxledger/stellar/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import { createDatabase, type DatabaseClient } from '../src/db/client.js';
import { customers, destinations, invoices, refunds } from '../src/db/schema.js';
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
import { documentedWebhook } from './openapi.js';

const CUSTOMER_ID = '00000000-0000-4000-8000-000000000001';
const INVOICE_ID = '00000000-0000-4000-8000-000000000002';
const SETTLEMENT = 'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ';
const CREATED_AT = '2026-12-16T12:00:00.000Z';

let database: DatabaseClient;
let app: ReturnType<typeof buildApp>;

/** A chain read through an RPC node that scans `scanLimit` ledgers per request. */
class FakeChain {
  latestLedger = 100;
  /** The node that answers event requests can be behind the one asked for its health. */
  eventsLedger: number | null = null;
  scanLimit = 400;
  eventRequests = 0;
  /** Runs before each answer, while the worker is in the middle of a scan. */
  onRequest: () => Promise<void> = async () => undefined;
  balance: StellarTreasury | Error = {
    balanceMinor: '0',
    lastModifiedLedger: null,
    asOfLedger: 100,
    terms: null,
  };
  readonly lookups: string[] = [];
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
    getEvents: async (request) => {
      await this.onRequest();
      this.eventRequests += 1;
      const latestLedger = this.eventsLedger ?? this.latestLedger;
      const first = request.startLedger;
      const last = Math.min(latestLedger, request.endLedger - 1, first + this.scanLimit - 1);
      return {
        events: this.events.filter(({ ledger }) => ledger >= first && ledger <= last),
        completeThroughLedger: last,
        latestLedger,
        oldestLedger: 1,
      };
    },
    getTransaction: async (txHash) => {
      await this.onRequest();
      this.lookups.push(txHash);
      return {
        status: 'SUCCESS',
        txHash,
        ledger: this.events.find((event) => event.txHash === txHash)?.ledger ?? null,
      };
    },
    getTreasury: async () => {
      await this.onRequest();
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

function ingestion(chain: Pick<FakeChain, 'rpc'>, webhooksEnabled = false): IngestionService {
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

/** Also holds each event to docs/openapi.json, which receivers build against. */
function queuedEvents(): { type: string; data: Record<string, unknown> }[] {
  const rows = database.sqlite
    .prepare('SELECT payload FROM webhook_deliveries ORDER BY rowid')
    .all() as { payload: string }[];
  return rows.map((row) => {
    const event = JSON.parse(row.payload) as { type: string; data: never };
    expect(documentedWebhook(event.type).safeParse(event).error?.issues ?? []).toEqual([]);
    return event;
  });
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
    chain.balance = { balanceMinor: '45', lastModifiedLedger: 24, asOfLedger: 100, terms: null };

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

  it('counts payments from the asset issuer, and settlements to it', async () => {
    const chain = new FakeChain();
    chain.add(
      makeTestSacTransferEvent({
        id: 'm1',
        txHash: 'tx-m1',
        eventName: 'mint',
        amount: 100n,
        ledger: 20,
        muxedId: 42n,
      }),
      makeTestSacTransferEvent({
        id: 'b1',
        txHash: 'tx-b1',
        eventName: 'burn',
        amount: 60n,
        ledger: 21,
        muxedId: null,
        fromAddress: TEST_CONTRACT_ID,
      }),
    );
    chain.balance = { balanceMinor: '40', lastModifiedLedger: 21, asOfLedger: 100, terms: null };
    await ingestion(chain, true).pollOnce();

    expect(await get('/books')).toMatchObject({
      status: 'balanced',
      ledger: { paymentsMinor: '100', settledMinor: '60', expectedBalanceMinor: '40' },
    });
    expect(await get(`/invoices/${INVOICE_ID}`)).toMatchObject({ status: 'paid' });
    expect(queuedEvents().map(({ type }) => type)).toEqual(['payment.received', 'invoice.paid']);
  });

  it('shows money the issuer clawed back as that, not as a settlement', async () => {
    const chain = new FakeChain();
    chain.add(
      payment('p1', 100n, 20),
      makeTestSacTransferEvent({
        id: 'c1',
        txHash: 'tx-c1',
        eventName: 'clawback',
        amount: 30n,
        ledger: 21,
        muxedId: null,
        fromAddress: TEST_CONTRACT_ID,
      }),
    );
    chain.balance = { balanceMinor: '70', lastModifiedLedger: 21, asOfLedger: 100, terms: null };
    await ingestion(chain).pollOnce();

    const books = await get<Books>('/books');
    expect(books).toMatchObject({
      status: 'balanced',
      ledger: { settledMinor: '0', clawedBackMinor: '30', expectedBalanceMinor: '70' },
    });
    expect(books.movements).toMatchObject([{ kind: 'clawback', amountMinor: '30' }]);
  });

  it('reports a mismatch with its exact size', async () => {
    const chain = new FakeChain();
    chain.add(payment('p1', 100n, 20));
    chain.balance = { balanceMinor: '99', lastModifiedLedger: 20, asOfLedger: 100, terms: null };
    await ingestion(chain).pollOnce();
    expect(await get('/books')).toMatchObject({ status: 'mismatch', differenceMinor: '-1' });
  });

  it('gives no verdict while a balance change has not been scanned yet', async () => {
    const chain = new FakeChain();
    chain.balance = { balanceMinor: '100', lastModifiedLedger: 101, asOfLedger: 101, terms: null };
    await ingestion(chain).pollOnce();
    expect(await get('/books')).toMatchObject({ status: 'catching_up' });
  });

  it.each([
    ['the balance read fails', new Error('rpc down')],
    [
      'the RPC node is behind the scan',
      { balanceMinor: '100', lastModifiedLedger: 20, asOfLedger: 100, terms: null },
    ],
  ])('drops the old balance when %s', async (_label, balance) => {
    const chain = new FakeChain();
    chain.add(payment('p1', 100n, 20));
    chain.balance = { balanceMinor: '100', lastModifiedLedger: 20, asOfLedger: 100, terms: null };
    const service = ingestion(chain);
    await service.pollOnce();
    expect(await get('/books')).toMatchObject({ status: 'balanced' });

    chain.latestLedger = 110;
    chain.add(payment('p2', 1n, 105));
    chain.balance = balance;
    await service.pollOnce();
    expect(await get('/books')).toMatchObject({ status: 'unchecked', chain: null });
  });

  it('never reports a mismatch while a scan is under way', async () => {
    const chain = new FakeChain();
    const service = ingestion(chain);
    chain.add(payment('p1', 100n, 20));
    chain.balance = { balanceMinor: '100', lastModifiedLedger: 20, asOfLedger: 100, terms: null };
    await service.pollOnce();

    // Read the books at every point where another process could.
    const seen = new Set<string>();
    chain.onRequest = async () => {
      seen.add((await get<Books>('/books')).status);
    };
    chain.latestLedger = 110;
    chain.add(payment('p2', 1n, 105), payment('p3', 2n, 106));
    chain.balance = { balanceMinor: '103', lastModifiedLedger: 106, asOfLedger: 110, terms: null };
    await service.pollOnce();

    expect([...seen]).toEqual(['balanced']);
    chain.onRequest = async () => undefined;
    expect(await get('/books')).toMatchObject({
      status: 'balanced',
      ledger: { paymentsMinor: '103' },
    });
  });

  it('keeps ingesting past a zero-value transfer', async () => {
    const chain = new FakeChain();
    chain.add(payment('zero', 0n, 20), payment('p1', 100n, 21));
    await ingestion(chain).pollOnce();
    expect(await get('/books')).toMatchObject({ ledger: { paymentsMinor: '100' } });
  });
});

describe('treasury terms', () => {
  const TERMS = { admin: 'G-ADMIN', settlementAddress: SETTLEMENT, reserveMinor: '30' };
  const treasury = (terms: StellarTreasury['terms'], balanceMinor = '100'): StellarTreasury => ({
    balanceMinor,
    lastModifiedLedger: 20,
    asOfLedger: 10_000,
    terms,
  });

  it('are absent until the contract has been read', async () => {
    expect(await get('/books')).toMatchObject({ treasury: null });
  });

  it('show who controls the money, where it goes and how much can be settled', async () => {
    const chain = new FakeChain();
    chain.add(payment('p1', 100n, 20));
    chain.balance = treasury(TERMS);
    await ingestion(chain).pollOnce();
    expect(await get('/books')).toMatchObject({
      status: 'balanced',
      treasury: { ...TERMS, availableToSettleMinor: '70' },
    });
  });

  it('never offer a negative amount to settle', async () => {
    const chain = new FakeChain();
    chain.balance = treasury(TERMS, '10');
    await ingestion(chain).pollOnce();
    expect(await get('/books')).toMatchObject({ treasury: { availableToSettleMinor: '0' } });
  });

  it('are kept when a later read fails', async () => {
    const chain = new FakeChain();
    chain.balance = treasury(TERMS);
    const service = ingestion(chain);
    await service.pollOnce();
    chain.latestLedger = 110;
    chain.balance = new Error('rpc down');
    await service.pollOnce();
    expect(await get('/books')).toMatchObject({
      status: 'unchecked',
      treasury: { ...TERMS, availableToSettleMinor: null },
    });
  });

  it('announce a new payout address once, with what it replaced', async () => {
    const chain = new FakeChain();
    chain.balance = treasury(TERMS);
    const service = ingestion(chain, true);
    await service.pollOnce();
    expect(queuedEvents()).toEqual([]);

    const changed = { ...TERMS, settlementAddress: 'G-ELSEWHERE' };
    chain.balance = treasury(changed);
    for (const latestLedger of [110, 120]) {
      chain.latestLedger = latestLedger;
      await service.pollOnce();
    }
    expect(queuedEvents()).toEqual([
      expect.objectContaining({
        type: 'treasury.changed',
        data: { contractId: TEST_CONTRACT_ID, previous: TERMS, current: changed },
      }),
    ]);

    // A node that is a ledger behind still reports what was true before.
    chain.balance = { ...treasury(TERMS), asOfLedger: 9999 };
    chain.latestLedger = 130;
    await service.pollOnce();
    expect(queuedEvents()).toHaveLength(1);
    expect(await get('/books')).toMatchObject({
      treasury: { settlementAddress: 'G-ELSEWHERE' },
    });
  });
});

describe('reading after a long break', () => {
  it('finds payments beyond the ledgers one request scans', async () => {
    const chain = new FakeChain();
    chain.latestLedger = 5000;
    chain.add(payment('p1', 60n, 20), payment('p2', 40n, 3456));
    chain.balance = {
      balanceMinor: '100',
      lastModifiedLedger: 3456,
      asOfLedger: 5000,
      terms: null,
    };

    await expect(ingestion(chain).pollOnce()).resolves.toMatchObject({
      inserted: 2,
      nextLedger: 5001,
      pages: 13,
    });
    expect(await get('/books')).toMatchObject({ status: 'balanced', differenceMinor: '0' });
  });

  it('keeps what it has read when the RPC fails halfway', async () => {
    const chain = new FakeChain();
    chain.latestLedger = 3000;
    chain.add(payment('p1', 60n, 20), payment('p2', 40n, 2500));
    chain.onRequest = async () => {
      if (chain.eventRequests === 2) {
        throw new Error('rpc down');
      }
    };
    const service = ingestion(chain);
    await expect(service.pollOnce()).rejects.toThrow('rpc down');
    expect(await get('/status')).toMatchObject({
      ingestion: { cursor: { lastStatus: 'failed', nextLedger: 810 } },
    });

    chain.onRequest = async () => undefined;
    await expect(service.pollOnce()).resolves.toMatchObject({
      fromLedger: 810,
      inserted: 1,
      nextLedger: 3001,
    });
  });

  it('waits for an RPC node that is behind instead of skipping its missing ledgers', async () => {
    const chain = new FakeChain();
    chain.eventsLedger = 97;
    chain.add(payment('p1', 100n, 99));
    const service = ingestion(chain);
    await expect(service.pollOnce()).resolves.toMatchObject({ inserted: 0, nextLedger: 98 });

    chain.eventsLedger = null;
    await expect(service.pollOnce()).resolves.toMatchObject({ inserted: 1, nextLedger: 101 });
  });

  it('looks a transaction up once, and stores nothing after one it cannot verify', async () => {
    const chain = new FakeChain();
    chain.add(
      payment('p1', 60n, 20),
      outgoing('r1', 10n, 21),
      makeTestRefundEvent({ paymentEventId: 'p1', amount: 10n, ledger: 21, txHash: 'tx-r1' }),
      payment('p2', 40n, 22),
      payment('p3', 5n, 23),
    );
    const { getTransaction } = chain.rpc;
    let failing = true;
    const rpc: SorobanRpcClient = {
      ...chain.rpc,
      getTransaction: (txHash) =>
        failing && txHash === 'tx-p2'
          ? Promise.reject(new Error('rpc down'))
          : getTransaction(txHash),
    };
    const service = ingestion({ rpc });

    await expect(service.pollOnce()).rejects.toThrow('rpc down');
    const stored = () =>
      database.sqlite.prepare('SELECT event_id FROM chain_payments ORDER BY ledger').pluck().all();
    expect(stored()).toEqual(['p1']);
    expect(chain.lookups.filter((txHash) => txHash === 'tx-r1')).toHaveLength(1);

    failing = false;
    await service.pollOnce();
    expect(stored()).toEqual(['p1', 'p2', 'p3']);
  });
});

describe('two processes writing at once', () => {
  it('does not lose a scan because the API wrote in the middle of a payment', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'muxledger-'));
    const file = path.join(folder, 'ledger.db');
    await database.sqlite.backup(file);
    database.close();
    database = createDatabase({ path: file });
    const api = createDatabase({ path: file });
    api.sqlite.pragma('busy_timeout = 0');

    // Between the worker's read and its write, the API adds a customer.
    const transaction = database.db.transaction.bind(database.db);
    let attempts = 0;
    database.db.transaction = (work, config) =>
      transaction((tx) => {
        tx.select().from(customers).get();
        attempts += 1;
        try {
          api.db
            .insert(customers)
            .values({ id: `c-${attempts}`, name: 'New', createdAt: CREATED_AT })
            .run();
        } catch {
          // The worker holds the write lock, so a real API waits for it.
        }
        return work(tx);
      }, config);

    const chain = new FakeChain();
    chain.add(payment('p1', 100n, 20));
    await expect(ingestion(chain).pollOnce()).resolves.toMatchObject({ inserted: 1 });
    expect(attempts).toBe(1);
    api.close();
    database.close();
    rmSync(folder, { recursive: true });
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

  it('count only when they come from the contract that was paid', async () => {
    const chain = new FakeChain();
    chain.add(payment('p1', 100n, 20));
    await ingestion(chain).pollOnce();
    database.db
      .insert(refunds)
      .values({
        eventId: 'r1',
        contractId: SETTLEMENT,
        assetContractId: TEST_ASSET_CONTRACT_ID,
        paymentRef: paymentRef('p1'),
        toAddress: SETTLEMENT,
        amountMinor: '100',
        txHash: 'tx-r1',
        ledger: 21,
        eventLedgerClosedAt: CREATED_AT,
        ingestedAt: CREATED_AT,
      })
      .run();

    const expected = { status: 'paid', paidAmountMinor: '100' };
    expect(await get(`/invoices/${INVOICE_ID}`)).toMatchObject(expected);
    expect(await get('/operator/invoices')).toMatchObject({ items: [expected] });
    expect(await get(`/payments?invoiceId=${INVOICE_ID}`)).toMatchObject([
      { refundedAmountMinor: null },
    ]);
  });
});

describe('an invoice in another asset', () => {
  it('is not paid by the same number of units of this one', async () => {
    database.db.update(invoices).set({ assetContractId: 'ANOTHER-ASSET' }).run();
    const chain = new FakeChain();
    chain.add(payment('p1', 100n, 20));
    await ingestion(chain, true).pollOnce();

    expect(await get(`/invoices/${INVOICE_ID}`)).toMatchObject({ status: 'unpaid' });
    expect(await get('/payments?unmatched=true')).toMatchObject([{ eventId: 'p1' }]);
    expect(queuedEvents().map((event) => event.type)).toEqual(['payment.received']);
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
