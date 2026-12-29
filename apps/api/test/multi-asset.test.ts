import { parseUint64, type Uint64String } from '@muxledger/domain';
import { makeTestRefundEvent, makeTestSacTransferEvent } from '@muxledger/stellar/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import type { DatabaseClient } from '../src/db/client.js';
import { IngestionService } from '../src/modules/ingestion/service.js';
import { FakeChain } from './fake-chain.js';
import {
  TEST_API_ACCESS_TOKEN,
  TEST_ASSET_CONTRACT_ID as XLM,
  TEST_CONTRACT_ID,
  TEST_OTHER_ASSET_CONTRACT_ID as USDC,
  makeTestEnv,
  migratedTestDatabase,
  testLogger,
} from './helpers.js';

const SETTLEMENT = 'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ';

let database: DatabaseClient;
let app: ReturnType<typeof buildApp>;
let customerId: string;

beforeEach(async () => {
  const config = makeTestEnv({ STELLAR_MORE_ASSET_CONTRACT_IDS: USDC });
  database = migratedTestDatabase();
  let muxedId = 0;
  app = buildApp({
    config,
    logger: testLogger(config),
    database,
    runtime: { generateMuxedId: () => parseUint64(String(++muxedId)) as Uint64String },
  });
  customerId = (await call<{ id: string }>('/customers', { name: 'Acme' })).id;
});

afterEach(() => app.close());

async function send(path: string, body?: Record<string, unknown>) {
  return app.inject({
    method: body === undefined ? 'GET' : 'POST',
    url: `/v1${path}`,
    headers: { authorization: `Bearer ${TEST_API_ACCESS_TOKEN}` },
    ...(body === undefined ? {} : { payload: body }),
  });
}

async function call<T = Record<string, unknown>>(
  path: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const response = await send(path, body);
  expect(response.statusCode, response.body).toBeLessThan(300);
  return response.json<T>();
}

interface NewInvoice {
  readonly id: string;
  readonly assetContractId: string;
  readonly destination: { readonly muxedId: string };
}

function bill(reference: string, amountMinor: string, assetContractId?: string) {
  return call<NewInvoice>('/invoices', {
    customerId,
    reference,
    amountMinor,
    issueAddress: true,
    ...(assetContractId === undefined ? {} : { assetContractId }),
  });
}

function pay(id: string, invoice: NewInvoice, amount: bigint, assetContractId: string) {
  return makeTestSacTransferEvent({
    id,
    txHash: `tx-${id}`,
    ledger: 20,
    amount,
    assetContractId,
    muxedId: BigInt(invoice.destination.muxedId),
  });
}

/** Reads the same chain once for each asset, as the worker's two loops do. */
async function read(
  events: Parameters<FakeChain['add']>,
  balances: Readonly<Record<string, string>>,
): Promise<void> {
  for (const [assetContractId, balanceMinor] of Object.entries(balances)) {
    const chain = new FakeChain();
    chain.add(...events);
    chain.balance = { balanceMinor, lastModifiedLedger: 30, asOfLedger: 100, terms: null };
    await new IngestionService({
      database,
      rpc: chain.rpc,
      logger: testLogger(makeTestEnv()),
      contractId: TEST_CONTRACT_ID,
      assetContractId,
      confirmationLag: 0,
      startLedger: 10,
      webhooksEnabled: true,
    }).pollOnce();
  }
}

describe('one treasury, two assets', () => {
  it('bills in the main asset unless told otherwise, and in nothing unknown', async () => {
    expect((await bill('A', '100')).assetContractId).toBe(XLM);
    expect((await bill('B', '100', USDC)).assetContractId).toBe(USDC);

    const invoice = { customerId, reference: 'C', amountMinor: '100' };
    const refused = await send('/invoices', { ...invoice, assetContractId: TEST_CONTRACT_ID });
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({ error: { code: 'asset_not_accepted' } });
    const books = await send(`/books?assetContractId=${TEST_CONTRACT_ID}`);
    expect(books.statusCode).toBe(400);
    expect(books.json()).toMatchObject({ error: { code: 'asset_not_accepted' } });
  });

  it('keeps books for each, and never adds one to the other', async () => {
    const inXlm = await bill('XLM', '100');
    const inUsdc = await bill('USDC', '30', USDC);
    await read([pay('x1', inXlm, 60n, XLM), pay('u1', inUsdc, 35n, USDC)], {
      [XLM]: '60',
      [USDC]: '35',
    });

    expect(await call('/books')).toMatchObject({
      assetContractId: XLM,
      status: 'balanced',
      ledger: { paymentsMinor: '60' },
    });
    expect(await call(`/books?assetContractId=${USDC}`)).toMatchObject({
      assetContractId: USDC,
      status: 'balanced',
      ledger: { paymentsMinor: '35' },
    });
    expect(await call(`/invoices/${inXlm.id}`)).toMatchObject({ status: 'partial' });
    expect(await call(`/invoices/${inUsdc.id}`)).toMatchObject({ status: 'overpaid' });

    const byAsset = [
      {
        assetContractId: XLM,
        expectedAmountMinor: '100',
        receivedAmountMinor: '60',
        outstandingAmountMinor: '40',
      },
      {
        assetContractId: USDC,
        expectedAmountMinor: '30',
        receivedAmountMinor: '35',
        outstandingAmountMinor: '0',
      },
    ];
    const customer = byAsset.map(
      ({ assetContractId, receivedAmountMinor, outstandingAmountMinor }) => ({
        assetContractId,
        receivedAmountMinor,
        outstandingAmountMinor,
      }),
    );
    expect(await call('/operator/overview')).toMatchObject({
      counts: { invoices: 2, payments: 2, openInvoices: 1 },
      totals: { expectedAmountMinor: '100', collectedAmountMinor: '60' },
      byAsset,
    });
    expect(await call('/operator/invoices')).toMatchObject({
      total: 2,
      counts: { all: 2, partial: 1, overpaid: 1 },
      totals: { receivedAmountMinor: '60' },
      byAsset,
    });
    expect(await call('/operator/invoices?status=overpaid')).toMatchObject({
      total: 1,
      byAsset: [{ assetContractId: XLM, receivedAmountMinor: '0' }, byAsset[1]],
    });
    expect(await call('/operator/customers')).toMatchObject({
      items: [
        {
          invoiceCount: 2,
          receivedAmountMinor: '60',
          outstandingAmountMinor: '40',
          byAsset: customer,
        },
      ],
      totals: { receivedAmountMinor: '60' },
      byAsset: customer,
    });
    for (const search of ['', '?q=tx-']) {
      expect(await call(`/operator/payments${search}`)).toMatchObject({
        total: 2,
        counts: { all: 2, invoice: 2 },
        filteredAmountMinor: '60',
        byAsset: [
          { assetContractId: XLM, amountMinor: '60' },
          { assetContractId: USDC, amountMinor: '35' },
        ],
      });
    }

    const paid = database.sqlite
      .prepare("SELECT payload FROM webhook_deliveries WHERE event_type = 'invoice.paid'")
      .all() as { payload: string }[];
    expect(paid.map(({ payload }) => JSON.parse(payload) as unknown)).toEqual([
      expect.objectContaining({
        data: expect.objectContaining({ reference: 'USDC', assetContractId: USDC }) as unknown,
      }),
    ]);
  });

  it('does not take a payment in one asset for a bill in the other', async () => {
    const invoice = await bill('XLM', '100');
    await read([pay('u1', invoice, 100n, USDC)], { [XLM]: '0', [USDC]: '100' });

    expect(await call(`/invoices/${invoice.id}`)).toMatchObject({
      status: 'unpaid',
      paidAmountMinor: '0',
    });
    // The money is not lost: it is in the books, and listed as having no owner.
    expect(await call(`/books?assetContractId=${USDC}`)).toMatchObject({ status: 'balanced' });
    expect(await call('/operator/payments')).toMatchObject({
      counts: { unmatched: 1 },
      items: [{ assetContractId: USDC, amountMinor: '100', invoiceId: null }],
    });
  });

  it("does not subtract a refund that was sent in the payment's other asset", async () => {
    const invoice = await bill('XLM', '100');
    await read(
      [
        pay('x1', invoice, 100n, XLM),
        makeTestSacTransferEvent({
          id: 'out',
          txHash: 'tx-refund',
          ledger: 21,
          amount: 40n,
          assetContractId: USDC,
          muxedId: null,
          fromAddress: TEST_CONTRACT_ID,
          destinationContractId: SETTLEMENT,
        }),
        makeTestRefundEvent({
          txHash: 'tx-refund',
          ledger: 21,
          paymentEventId: 'x1',
          amount: 40n,
          assetContractId: USDC,
        }),
      ],
      { [XLM]: '100', [USDC]: '0' },
    );
    expect(await call(`/invoices/${invoice.id}`)).toMatchObject({
      status: 'paid',
      paidAmountMinor: '100',
    });
    expect(await call(`/books?assetContractId=${USDC}`)).toMatchObject({
      ledger: { refundedMinor: '40' },
    });
  });
});
