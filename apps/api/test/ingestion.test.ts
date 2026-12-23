import { parseUint64 } from '@muxledger/domain';
import type {
  SorobanRpcClient,
  StellarContractEvent,
  StellarEventsPage,
  StellarEventsRequest,
  StellarRpcHealth,
  StellarTransactionResult,
} from '@muxledger/stellar';
import { makeTestSacTransferEvent } from '@muxledger/stellar/testing';
import { afterEach, describe, expect, it } from 'vitest';

import {
  TEST_ASSET_CONTRACT_ID,
  TEST_CONTRACT_ID,
  makeTestEnv,
  migratedTestDatabase,
  testLogger,
  emptyContractBalance,
} from './helpers.js';
import type { DatabaseClient } from '../src/db/client.js';
import { customers, destinations, ingestionCursors } from '../src/db/schema.js';
import { CustomerService } from '../src/modules/customers/service.js';
import { DestinationService } from '../src/modules/destinations/service.js';
import { IngestionError } from '../src/modules/ingestion/errors.js';
import { IngestionService } from '../src/modules/ingestion/service.js';

const databases: DatabaseClient[] = [];
const NOW = () => new Date('2026-12-16T12:00:00.000Z');
const STREAM_KEY = `testnet:${TEST_ASSET_CONTRACT_ID}:${TEST_CONTRACT_ID}`;
const MAX_UINT64 = '18446744073709551615';

afterEach(() => {
  for (const database of databases.splice(0)) {
    database.close();
  }
});

function setupDatabase(): DatabaseClient {
  const database = migratedTestDatabase();
  databases.push(database);
  return database;
}

function health(overrides: Partial<StellarRpcHealth> = {}): StellarRpcHealth {
  return {
    status: 'healthy',
    latestLedger: 100,
    oldestLedger: 50,
    ledgerRetentionWindow: 120_960,
    ...overrides,
  };
}

function page(
  events: StellarContractEvent[],
  overrides: Partial<StellarEventsPage> = {},
): StellarEventsPage {
  return {
    events,
    cursor: 'cursor-1',
    latestLedger: 100,
    oldestLedger: 50,
    ...overrides,
  };
}

interface FakeRpcState {
  health: StellarRpcHealth;
  pages: StellarEventsPage[];
  transactions: Map<string, StellarTransactionResult>;
  eventsCalls: StellarEventsRequest[];
  transactionCalls: string[];
  healthCalls: number;
}

function makeFakeRpc(
  initialHealth: StellarRpcHealth,
  initialPages: StellarEventsPage[],
  transactions: StellarTransactionResult[] = [],
): { rpc: SorobanRpcClient; state: FakeRpcState } {
  const state: FakeRpcState = {
    health: initialHealth,
    pages: [...initialPages],
    transactions: new Map(transactions.map((tx) => [tx.txHash.toLowerCase(), tx])),
    eventsCalls: [],
    transactionCalls: [],
    healthCalls: 0,
  };

  return {
    state,
    rpc: {
      getContractBalance: emptyContractBalance,
      async getHealth(): Promise<StellarRpcHealth> {
        state.healthCalls += 1;
        return { ...state.health };
      },
      async getEvents(request: StellarEventsRequest): Promise<StellarEventsPage> {
        state.eventsCalls.push(request);
        const next = state.pages.shift();
        if (!next) {
          throw new Error('Unexpected getEvents call in test fake');
        }
        return next;
      },
      async getTransaction(txHash: string): Promise<StellarTransactionResult> {
        state.transactionCalls.push(txHash);
        return (
          state.transactions.get(txHash.toLowerCase()) ?? {
            status: 'NOT_FOUND',
            txHash,
            ledger: null,
          }
        );
      },
    },
  };
}

function makeService(
  database: DatabaseClient,
  rpc: SorobanRpcClient,
  overrides: Partial<ConstructorParameters<typeof IngestionService>[0]> = {},
  logs: string[] = [],
): IngestionService {
  const env = makeTestEnv({ LOG_LEVEL: 'debug' });
  return new IngestionService({
    database,
    rpc,
    logger: testLogger(env, logs),
    contractId: TEST_CONTRACT_ID,
    assetContractId: TEST_ASSET_CONTRACT_ID,
    confirmationLag: 1,
    startLedger: 99,
    now: NOW,
    ...overrides,
  });
}

function seedCustomerAndDestination(
  database: DatabaseClient,
  options: { muxedId?: string; destinationId?: string; customerId?: string } = {},
): { customerId: string; destinationId: string } {
  const customerId = options.customerId ?? 'cust-1';
  const destinationId = options.destinationId ?? 'dest-1';
  database.db
    .insert(customers)
    .values({ id: customerId, name: 'Acme', externalRef: null, createdAt: NOW().toISOString() })
    .run();
  database.db
    .insert(destinations)
    .values({
      id: destinationId,
      contractId: TEST_CONTRACT_ID,
      muxedId: options.muxedId ?? '42',
      address: `W-${destinationId}`,
      customerId,
      invoiceId: null,
      createdAt: NOW().toISOString(),
    })
    .run();
  return { customerId, destinationId };
}

function cursorValue(database: DatabaseClient): number | null | undefined {
  const row = database.sqlite
    .prepare('SELECT next_ledger FROM ingestion_cursors WHERE stream_key = ?')
    .get(STREAM_KEY) as { next_ledger: number | null } | undefined;
  return row?.next_ledger;
}

function setCursor(database: DatabaseClient, nextLedger: number): void {
  database.sqlite
    .prepare('UPDATE ingestion_cursors SET next_ledger = ? WHERE stream_key = ?')
    .run(nextLedger, STREAM_KEY);
}

function paymentRows(database: DatabaseClient) {
  return database.sqlite
    .prepare(
      'SELECT event_id, contract_id, asset_contract_id, muxed_id, destination_id, from_address, amount_minor, tx_hash, ledger FROM chain_payments ORDER BY event_id',
    )
    .all() as Record<string, unknown>[];
}

async function expectIngestionError(
  promise: Promise<unknown>,
  code: string,
): Promise<IngestionError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(IngestionError);
    expect((error as IngestionError).code).toBe(code);
    return error as IngestionError;
  }
  throw new Error(`Expected ingestion error ${code}`);
}

describe('IngestionService cursor and retention policy', () => {
  it('initializes at latestLedger, waits for the confirmation lag, then scans plain ranges', async () => {
    const database = setupDatabase();
    const { rpc, state } = makeFakeRpc(health(), [page([], { cursor: 'empty-page' })]);
    const service = makeService(database, rpc, { startLedger: undefined });

    const idle = await service.pollOnce();
    expect(idle).toEqual({ status: 'idle', nextLedger: 100, latestLedger: 100 });
    expect(cursorValue(database)).toBe(100);
    expect(state.eventsCalls).toHaveLength(0);

    state.health = health({ latestLedger: 101 });
    const processed = await service.pollOnce();

    expect(processed).toEqual({
      status: 'processed',
      fromLedger: 100,
      toLedger: 100,
      nextLedger: 101,
      latestLedger: 101,
      pages: 1,
      inserted: 0,
      duplicates: 0,
      ignored: 0,
      unmatched: 0,
    });
    expect(cursorValue(database)).toBe(101);
    expect(state.eventsCalls).toEqual([
      {
        contractIds: [TEST_ASSET_CONTRACT_ID, TEST_CONTRACT_ID],
        startLedger: 100,
        endLedger: 101,
        limit: 100,
      },
    ]);
  });

  it('uses an explicit start ledger within the retained range', async () => {
    const database = setupDatabase();
    const { rpc, state } = makeFakeRpc(health({ latestLedger: 100, oldestLedger: 50 }), [page([])]);
    const service = makeService(database, rpc, { startLedger: 50 });

    const result = await service.pollOnce();

    expect(result).toMatchObject({
      status: 'processed',
      fromLedger: 50,
      toLedger: 99,
      nextLedger: 100,
    });
    expect(state.eventsCalls[0]).toMatchObject({ startLedger: 50, endLedger: 100 });
  });

  it('rejects an explicit start ledger outside retained history before initializing a cursor', async () => {
    const database = setupDatabase();
    const { rpc, state } = makeFakeRpc(health({ latestLedger: 100, oldestLedger: 50 }), []);
    const service = makeService(database, rpc, { startLedger: 49 });

    await expectIngestionError(service.pollOnce(), 'INGESTION_START_LEDGER_OUT_OF_RETENTION');

    expect(cursorValue(database)).toBeNull();
    expect(state.eventsCalls).toHaveLength(0);
    const telemetry = database.sqlite
      .prepare(
        `SELECT next_ledger, last_poll_status, last_poll_error_code, latest_ledger, oldest_ledger
         FROM ingestion_cursors WHERE stream_key = ?`,
      )
      .get(STREAM_KEY);
    expect(telemetry).toEqual({
      next_ledger: null,
      last_poll_status: 'failed',
      last_poll_error_code: 'INGESTION_START_LEDGER_OUT_OF_RETENTION',
      latest_ledger: 100,
      oldest_ledger: 50,
    });
  });

  it('fails closed on a retention gap without querying or advancing', async () => {
    const database = setupDatabase();
    database.db
      .insert(ingestionCursors)
      .values({ streamKey: STREAM_KEY, nextLedger: 10, updatedAt: NOW().toISOString() })
      .run();
    const { rpc, state } = makeFakeRpc(health({ latestLedger: 100, oldestLedger: 50 }), []);
    const logs: string[] = [];
    const service = makeService(database, rpc, {}, logs);

    await expectIngestionError(service.pollOnce(), 'INGESTION_RETENTION_GAP');

    expect(cursorValue(database)).toBe(10);
    expect(state.eventsCalls).toHaveLength(0);
    expect(logs.join('')).toContain('ingestion.retention_gap');
  });

  it('fails closed when the stored cursor is ahead of the RPC latest ledger', async () => {
    const database = setupDatabase();
    database.db
      .insert(ingestionCursors)
      .values({ streamKey: STREAM_KEY, nextLedger: 103, updatedAt: NOW().toISOString() })
      .run();
    const { rpc, state } = makeFakeRpc(health({ latestLedger: 100, oldestLedger: 50 }), []);
    const logs: string[] = [];
    const service = makeService(database, rpc, {}, logs);

    await expectIngestionError(service.pollOnce(), 'INGESTION_CURSOR_AHEAD');

    expect(cursorValue(database)).toBe(103);
    expect(state.eventsCalls).toHaveLength(0);
    expect(logs.join('')).toContain('ingestion.cursor_ahead');
    const row = database.db
      .select({
        lastStatus: ingestionCursors.lastPollStatus,
        code: ingestionCursors.lastPollErrorCode,
      })
      .from(ingestionCursors)
      .get();
    expect(row).toEqual({ lastStatus: 'failed', code: 'INGESTION_CURSOR_AHEAD' });
  });

  it('allows a cursor one ledger past latest as an idle zero-lag stream', async () => {
    const database = setupDatabase();
    database.db
      .insert(ingestionCursors)
      .values({ streamKey: STREAM_KEY, nextLedger: 101, updatedAt: NOW().toISOString() })
      .run();
    const { rpc, state } = makeFakeRpc(health({ latestLedger: 100, oldestLedger: 50 }), []);
    const service = makeService(database, rpc, { confirmationLag: 0 });

    await expect(service.pollOnce()).resolves.toEqual({
      status: 'idle',
      nextLedger: 101,
      latestLedger: 100,
    });
    expect(state.eventsCalls).toHaveLength(0);
    expect(cursorValue(database)).toBe(101);
  });

  it('aborts before work when the signal is already aborted', async () => {
    const database = setupDatabase();
    const { rpc, state } = makeFakeRpc(health(), []);
    const service = makeService(database, rpc);
    const controller = new AbortController();
    controller.abort();

    await expect(service.pollOnce(controller.signal)).rejects.toMatchObject({
      name: 'IngestionAbortedError',
    });
    expect(state.healthCalls).toBe(0);
    expect(cursorValue(database)).toBeUndefined();
  });
});

describe('IngestionService verification and idempotency', () => {
  it('verifies and stores a matching payment with exact uint64/i128 strings and attributes it', async () => {
    const database = setupDatabase();
    const { destinationId } = seedCustomerAndDestination(database, { muxedId: MAX_UINT64 });
    const event = makeTestSacTransferEvent({
      id: '0000000000000099000-0000000001',
      ledger: 99,
      txHash: 'tx-1',
      muxedId: 18_446_744_073_709_551_615n,
      amount: 9_007_199_254_740_993n,
    });
    const { rpc, state } = makeFakeRpc(
      health(),
      [page([event])],
      [{ status: 'SUCCESS', txHash: 'tx-1', ledger: 99 }],
    );
    const logs: string[] = [];
    const service = makeService(database, rpc, {}, logs);

    const result = await service.pollOnce();

    expect(result).toEqual({
      status: 'processed',
      fromLedger: 99,
      toLedger: 99,
      nextLedger: 100,
      latestLedger: 100,
      pages: 1,
      inserted: 1,
      duplicates: 0,
      ignored: 0,
      unmatched: 0,
    });
    expect(state.transactionCalls).toEqual(['tx-1']);
    expect(paymentRows(database)).toEqual([
      expect.objectContaining({
        event_id: '0000000000000099000-0000000001',
        contract_id: TEST_CONTRACT_ID,
        asset_contract_id: TEST_ASSET_CONTRACT_ID,
        muxed_id: MAX_UINT64,
        destination_id: destinationId,
        amount_minor: '9007199254740993',
        tx_hash: 'tx-1',
        ledger: 99,
      }),
    ]);
    expect(cursorValue(database)).toBe(100);
    expect(logs.join('')).toContain('ingestion.poll_completed');
  });

  it('records duplicates as no-ops on replay without double-applying', async () => {
    const database = setupDatabase();
    seedCustomerAndDestination(database);
    const event = makeTestSacTransferEvent({
      id: 'event-replay',
      ledger: 99,
      txHash: 'tx-replay',
      muxedId: 42n,
      amount: 500n,
    });
    const first = makeFakeRpc(
      health(),
      [page([event])],
      [{ status: 'SUCCESS', txHash: 'tx-replay', ledger: 99 }],
    );
    await makeService(database, first.rpc).pollOnce();
    expect(paymentRows(database)).toHaveLength(1);
    expect(cursorValue(database)).toBe(100);

    setCursor(database, 99);
    const second = makeFakeRpc(
      health(),
      [page([event])],
      [{ status: 'SUCCESS', txHash: 'tx-replay', ledger: 99 }],
    );
    const result = await makeService(database, second.rpc).pollOnce();

    expect(result).toMatchObject({ inserted: 0, duplicates: 1, unmatched: 0 });
    expect(paymentRows(database)).toHaveLength(1);
    expect(cursorValue(database)).toBe(100);
  });

  it('stores unmatched payments without a destination for later inspection', async () => {
    const database = setupDatabase();
    const event = makeTestSacTransferEvent({
      id: 'event-unmatched',
      ledger: 99,
      txHash: 'tx-unmatched',
      muxedId: 999n,
    });
    const fake = makeFakeRpc(
      health(),
      [page([event])],
      [{ status: 'SUCCESS', txHash: 'tx-unmatched', ledger: 99 }],
    );

    const result = await makeService(database, fake.rpc).pollOnce();

    expect(result).toMatchObject({ inserted: 1, unmatched: 1, ignored: 0 });
    expect(paymentRows(database)).toEqual([
      expect.objectContaining({ event_id: 'event-unmatched', destination_id: null }),
    ]);
    expect(cursorValue(database)).toBe(100);
  });

  it('ignores unrelated, non-transfer, and unsuccessful events and advances', async () => {
    const database = setupDatabase();
    seedCustomerAndDestination(database, { muxedId: '42' });
    const events = [
      makeTestSacTransferEvent({
        id: 'other-asset',
        ledger: 99,
        assetContractId: TEST_CONTRACT_ID,
      }),
      makeTestSacTransferEvent({ id: 'system', ledger: 99, type: 'system' }),
      makeTestSacTransferEvent({ id: 'mint', ledger: 99, eventName: 'mint' }),
      makeTestSacTransferEvent({
        id: 'unsuccessful',
        ledger: 99,
        inSuccessfulContractCall: false,
      }),
    ];
    const fake = makeFakeRpc(health(), [page(events)]);

    const result = await makeService(database, fake.rpc).pollOnce();

    expect(result).toMatchObject({ inserted: 0, duplicates: 0, ignored: 4 });
    expect(paymentRows(database)).toEqual([]);
    expect(fake.state.transactionCalls).toEqual([]);
    expect(cursorValue(database)).toBe(100);
  });

  it('ignores a matching event whose verified transaction status is FAILED', async () => {
    const database = setupDatabase();
    const event = makeTestSacTransferEvent({
      id: 'event-failed',
      ledger: 99,
      txHash: 'tx-failed',
      muxedId: 42n,
    });
    const fake = makeFakeRpc(
      health(),
      [page([event])],
      [{ status: 'FAILED', txHash: 'tx-failed', ledger: 99 }],
    );

    const result = await makeService(database, fake.rpc).pollOnce();

    expect(result).toMatchObject({ inserted: 0, ignored: 1 });
    expect(paymentRows(database)).toEqual([]);
    expect(cursorValue(database)).toBe(100);
  });

  it.each([
    [
      'NOT_FOUND',
      { status: 'NOT_FOUND' as const, txHash: 'tx-bad', ledger: null },
      'INGESTION_TRANSACTION_UNVERIFIED',
    ],
    [
      'ledger mismatch',
      { status: 'SUCCESS' as const, txHash: 'tx-bad', ledger: 98 },
      'INGESTION_TRANSACTION_MISMATCH',
    ],
  ])('fails closed on transaction verification failure: %s', async (_label, transaction, code) => {
    const database = setupDatabase();
    const event = makeTestSacTransferEvent({
      id: 'event-bad-tx',
      ledger: 99,
      txHash: 'tx-bad',
      muxedId: 42n,
    });
    const fake = makeFakeRpc(health(), [page([event])], [transaction]);

    await expectIngestionError(makeService(database, fake.rpc).pollOnce(), code);

    expect(paymentRows(database)).toEqual([]);
    expect(cursorValue(database)).toBe(99);
  });

  it('fails closed when the verified transaction hash does not match the event', async () => {
    const database = setupDatabase();
    const event = makeTestSacTransferEvent({
      id: 'event-bad-hash',
      ledger: 99,
      txHash: 'tx-bad',
      muxedId: 42n,
    });
    const fake = makeFakeRpc(
      health(),
      [page([event])],
      [{ status: 'SUCCESS', txHash: 'tx-bad', ledger: 99 }],
    );
    fake.state.transactions.set('tx-bad', {
      status: 'SUCCESS',
      txHash: 'different-tx',
      ledger: 99,
    });

    await expectIngestionError(
      makeService(database, fake.rpc).pollOnce(),
      'INGESTION_TRANSACTION_MISMATCH',
    );

    expect(paymentRows(database)).toEqual([]);
    expect(cursorValue(database)).toBe(99);
  });

  it('fails closed on malformed matching SAC data without advancing the cursor', async () => {
    const database = setupDatabase();
    const base = makeTestSacTransferEvent({ id: 'event-malformed', ledger: 99, txHash: 'tx-1' });
    const malformed: StellarContractEvent = {
      ...base,
      value: {
        ...base.value,
        type: 'scvString',
        str: 'not-a-map',
      } as unknown as StellarContractEvent['value'],
    };
    const fake = makeFakeRpc(health(), [page([malformed])]);

    await makeService(database, fake.rpc)
      .pollOnce()
      .then(
        () => {
          throw new Error('Expected malformed event to fail');
        },
        (error: unknown) => {
          expect(error).toMatchObject({ name: 'SacEventError', code: 'INVALID_SAC_EVENT' });
        },
      );

    expect(paymentRows(database)).toEqual([]);
    expect(cursorValue(database)).toBe(99);
    expect(fake.state.transactionCalls).toEqual([]);
  });
});

describe('IngestionService pagination and bounds', () => {
  it('pages with the opaque cursor and stops at the safe upper ledger', async () => {
    const database = setupDatabase();
    const events = [
      makeTestSacTransferEvent({ id: 'event-1', ledger: 100, txHash: 'tx-1', muxedId: 1n }),
      makeTestSacTransferEvent({ id: 'event-2', ledger: 100, txHash: 'tx-2', muxedId: 2n }),
      makeTestSacTransferEvent({ id: 'event-3', ledger: 101, txHash: 'tx-3', muxedId: 3n }),
      makeTestSacTransferEvent({ id: 'event-beyond', ledger: 102, txHash: 'tx-4', muxedId: 4n }),
    ];
    const fake = makeFakeRpc(
      health({ latestLedger: 102 }),
      [
        page([events[0] as StellarContractEvent, events[1] as StellarContractEvent], {
          cursor: 'page-1',
        }),
        page([events[2] as StellarContractEvent, events[3] as StellarContractEvent], {
          cursor: 'page-2',
        }),
      ],
      [
        { status: 'SUCCESS', txHash: 'tx-1', ledger: 100 },
        { status: 'SUCCESS', txHash: 'tx-2', ledger: 100 },
        { status: 'SUCCESS', txHash: 'tx-3', ledger: 101 },
      ],
    );
    const service = makeService(database, fake.rpc, {
      startLedger: 100,
      pageLimit: 2,
    });

    const result = await service.pollOnce();

    expect(result).toMatchObject({
      status: 'processed',
      fromLedger: 100,
      toLedger: 101,
      nextLedger: 102,
      pages: 2,
      inserted: 3,
    });
    expect(paymentRows(database).map((row) => row.event_id)).toEqual([
      'event-1',
      'event-2',
      'event-3',
    ]);
    expect(fake.state.eventsCalls).toEqual([
      {
        contractIds: [TEST_ASSET_CONTRACT_ID, TEST_CONTRACT_ID],
        startLedger: 100,
        endLedger: 102,
        limit: 2,
      },
      { contractIds: [TEST_ASSET_CONTRACT_ID, TEST_CONTRACT_ID], cursor: 'page-1', limit: 2 },
    ]);
    expect(cursorValue(database)).toBe(102);
  });

  it('rejects repeated cursors and leaves the cursor unchanged', async () => {
    const database = setupDatabase();
    const event = makeTestSacTransferEvent({ id: 'event-1', ledger: 100, txHash: 'tx-1' });
    const fake = makeFakeRpc(
      health({ latestLedger: 102 }),
      [page([event], { cursor: 'same' }), page([event], { cursor: 'same' })],
      [{ status: 'SUCCESS', txHash: 'tx-1', ledger: 100 }],
    );
    const service = makeService(database, fake.rpc, { startLedger: 100, pageLimit: 1 });

    await expectIngestionError(service.pollOnce(), 'INGESTION_INVALID_CURSOR');

    expect(cursorValue(database)).toBe(100);
  });

  it('enforces the page-count guard fail-closed', async () => {
    const database = setupDatabase();
    const event = makeTestSacTransferEvent({ id: 'event-1', ledger: 100, txHash: 'tx-1' });
    const fake = makeFakeRpc(
      health({ latestLedger: 102 }),
      [page([event], { cursor: 'page-1' }), page([event], { cursor: 'page-2' })],
      [{ status: 'SUCCESS', txHash: 'tx-1', ledger: 100 }],
    );
    const service = makeService(database, fake.rpc, {
      startLedger: 100,
      pageLimit: 1,
      maxPages: 1,
    });

    await expectIngestionError(service.pollOnce(), 'INGESTION_PAGE_LIMIT');
    expect(cursorValue(database)).toBe(100);
  });
});

describe('Destination issuance collision guard with ingested payments', () => {
  it('skips a generated muxed id that already appears in an unmatched ingested payment', async () => {
    const database = setupDatabase();
    const env = makeTestEnv();
    const customerService = new CustomerService({ database, now: NOW });
    const customer = customerService.create({ name: 'Acme' });

    const event = makeTestSacTransferEvent({
      id: 'event-preexisting',
      ledger: 99,
      txHash: 'tx-preexisting',
      muxedId: 7n,
    });
    const fake = makeFakeRpc(
      health(),
      [page([event])],
      [{ status: 'SUCCESS', txHash: 'tx-preexisting', ledger: 99 }],
    );
    await makeService(database, fake.rpc, { logger: testLogger(env) }).pollOnce();

    const generated = [parseUint64('7'), parseUint64('8')];
    let index = 0;
    const destinationService = new DestinationService({
      database,
      contractId: TEST_CONTRACT_ID,
      now: NOW,
      generateMuxedId: () => generated[index++] ?? parseUint64('9'),
    });

    const destination = destinationService.create({ customerId: customer.id });

    expect(destination.muxedId).toBe('8');
    expect(destination.address).toBe(
      'WAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAABDX4A',
    );
  });
});
