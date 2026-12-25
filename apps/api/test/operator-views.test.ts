import { parseUint64, type Uint64String } from '@muxledger/domain';
import { afterEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import type { DatabaseClient } from '../src/db/client.js';
import { chainPayments, refunds } from '../src/db/schema.js';
import {
  TEST_API_ACCESS_TOKEN,
  TEST_ASSET_CONTRACT_ID,
  TEST_CONTRACT_ID,
  makeTestEnv,
  migratedTestDatabase,
  testLogger,
} from './helpers.js';

const AUTH_HEADERS = { authorization: `Bearer ${TEST_API_ACCESS_TOKEN}` };
const MAX_I128 = '170141183460469231731687303715884105727';
const apps: ReturnType<typeof buildApp>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

function makeApp() {
  const env = makeTestEnv({ LOG_LEVEL: 'silent' });
  const database = migratedTestDatabase();
  let idSequence = 0;
  let muxSequence = 0;
  let clockSequence = 0;
  const app = buildApp({
    config: env,
    logger: testLogger(env),
    database,
    runtime: {
      newId: () => `00000000-0000-4000-8000-${String(++idSequence).padStart(12, '0')}`,
      now: () => new Date(Date.UTC(2026, 11, 16, 12, 0, ++clockSequence)),
      generateMuxedId: () => parseUint64(String(++muxSequence)) as Uint64String,
    },
  });
  apps.push(app);
  return { app, database };
}

interface Seeded {
  readonly app: ReturnType<typeof buildApp>;
  readonly database: DatabaseClient;
  readonly customers: {
    readonly a: { id: string };
    readonly b: { id: string };
    readonly c: { id: string };
  };
  readonly invoices: {
    readonly a1: { id: string };
    readonly a2: { id: string };
    readonly b1: { id: string };
    readonly b2: { id: string };
  };
  readonly destinations: {
    readonly a1: { id: string; address: string; muxedId: string };
    readonly a2: { id: string; address: string; muxedId: string };
    readonly b1: { id: string; address: string; muxedId: string };
    readonly b2: { id: string; address: string; muxedId: string };
    readonly c: { id: string; address: string; muxedId: string };
  };
}

async function post<T>(
  app: ReturnType<typeof buildApp>,
  url: string,
  payload: Record<string, unknown>,
): Promise<T> {
  const response = await app.inject({
    method: 'POST',
    url,
    headers: AUTH_HEADERS,
    payload,
  });
  expect(response.statusCode, response.body).toBe(201);
  return response.json<T>();
}

async function seed(): Promise<Seeded> {
  const { app, database } = makeApp();
  const a = await post<{ id: string }>(app, '/v1/customers', {
    name: 'Zoë & Fils',
    externalRef: 'crm-a',
  });
  const b = await post<{ id: string }>(app, '/v1/customers', {
    name: 'Acme Industries',
    externalRef: 'crm-b',
  });
  const c = await post<{ id: string }>(app, '/v1/customers', { name: 'Beta LLC' });

  const a1 = await post<{ id: string }>(app, '/v1/invoices', {
    customerId: a.id,
    reference: 'INV-A1',
    amountMinor: '1000',
  });
  const a2 = await post<{ id: string }>(app, '/v1/invoices', {
    customerId: a.id,
    reference: 'INV-A2',
    amountMinor: '500',
  });
  const b1 = await post<{ id: string }>(app, '/v1/invoices', {
    customerId: b.id,
    reference: 'INV-B1',
    amountMinor: '2000',
  });
  const b2 = await post<{ id: string }>(app, '/v1/invoices', {
    customerId: b.id,
    reference: 'INV-B2',
    amountMinor: MAX_I128,
  });

  const destA1 = await post<{ id: string; address: string; muxedId: string }>(
    app,
    '/v1/destinations',
    { invoiceId: a1.id },
  );
  const destA2 = await post<{ id: string; address: string; muxedId: string }>(
    app,
    '/v1/destinations',
    { customerId: a.id },
  );
  const destB1 = await post<{ id: string; address: string; muxedId: string }>(
    app,
    '/v1/destinations',
    { invoiceId: b1.id },
  );
  const destB2 = await post<{ id: string; address: string; muxedId: string }>(
    app,
    '/v1/destinations',
    { invoiceId: b2.id },
  );
  const destC = await post<{ id: string; address: string; muxedId: string }>(
    app,
    '/v1/destinations',
    { customerId: c.id },
  );

  const contractId = TEST_CONTRACT_ID;
  const assetContractId = TEST_ASSET_CONTRACT_ID;
  const timestamp = '2026-12-16T12:00:00.000Z';
  const from = 'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ';
  const payment = (
    eventId: string,
    ledger: number,
    transactionIndex: number,
    destination: { id: string; muxedId: string } | null,
    amountMinor: string,
    txHash: string,
  ) => ({
    eventId,
    contractId,
    assetContractId,
    muxedId: destination?.muxedId ?? '999999999999999999',
    destinationId: destination?.id ?? null,
    fromAddress: from,
    amountMinor,
    txHash,
    ledger,
    transactionIndex,
    operationIndex: 0,
    eventLedgerClosedAt: timestamp,
    ingestedAt: timestamp,
  });

  database.db
    .insert(chainPayments)
    .values([
      payment('evt-1', 101, 0, destA1, '400', 'tx-hash-0001'),
      payment('evt-2', 102, 1, destA1, '600', 'tx-hash-0002'),
      payment('evt-3', 102, 0, destA2, '250', 'tx-hash-0003'),
      payment('evt-4', 100, 0, destB1, '2100', 'tx-hash-0004'),
      payment('evt-5', 103, 0, null, '77', 'tx-hash-0005'),
      payment('evt-6', 104, 0, destB2, '1', 'tx-hash-0006'),
      payment('evt-7', 104, 1, destB2, MAX_I128, 'tx-hash-0007'),
    ])
    .run();

  return {
    app,
    database,
    customers: { a, b, c },
    invoices: { a1, a2, b1, b2 },
    destinations: { a1: destA1, a2: destA2, b1: destB1, b2: destB2, c: destC },
  };
}

async function get<T>(
  app: ReturnType<typeof buildApp>,
  url: string,
): Promise<{ statusCode: number; body: T; raw: string }> {
  const response = await app.inject({ method: 'GET', url, headers: AUTH_HEADERS });
  return { statusCode: response.statusCode, body: response.json<T>(), raw: response.body };
}

describe('operator view endpoints', () => {
  it('requires bearer authentication', async () => {
    const { app } = makeApp();
    for (const url of [
      '/v1/operator/overview',
      '/v1/operator/customers',
      '/v1/operator/invoices',
      '/v1/operator/destinations',
      '/v1/operator/payments',
      '/v1/operator/invoices/export',
      '/v1/operator/payments/export',
    ]) {
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(401);
      expect(response.headers['www-authenticate']).toBe('Bearer');
    }
  });

  it('builds the overview from joined records with exact totals', async () => {
    const { app, invoices, customers, destinations } = await seed();
    const response = await get<{
      counts: Record<string, number>;
      totals: Record<string, string>;
      recentPayments: {
        eventId: string;
        invoiceReference: string | null;
        customerName: string | null;
      }[];
      attentionInvoices: { id: string; reference: string; customerName: string }[];
    }>(app, '/v1/operator/overview');
    expect(response.statusCode).toBe(200);
    expect(response.body.counts).toEqual({
      customers: 3,
      invoices: 4,
      destinations: 5,
      payments: 7,
      unmatchedPayments: 1,
      invoiceAttributedPayments: 5,
      openInvoices: 1,
    });
    expect(response.body.totals).toEqual({
      expectedAmountMinor: (BigInt(MAX_I128) + 3500n).toString(),
      collectedAmountMinor: (BigInt(MAX_I128) + 3101n).toString(),
      outstandingAmountMinor: '500',
    });
    expect(response.body.recentPayments.map((payment) => payment.eventId)).toEqual([
      'evt-7',
      'evt-6',
      'evt-5',
      'evt-2',
      'evt-3',
    ]);
    expect(response.body.recentPayments[0]).toMatchObject({
      invoiceReference: 'INV-B2',
      customerName: 'Acme Industries',
    });
    expect(response.body.recentPayments[2]).toMatchObject({
      invoiceReference: null,
      customerName: null,
    });
    expect(response.body.recentPayments[4]).toMatchObject({
      invoiceReference: null,
      customerName: 'Zoë & Fils',
    });
    expect(response.body.attentionInvoices).toEqual([
      expect.objectContaining({
        id: invoices.a2.id,
        reference: 'INV-A2',
        customerName: 'Zoë & Fils',
        outstandingAmountMinor: '500',
      }),
    ]);
    expect(customers.a.id).toBeDefined();
    expect(destinations.c.id).toBeDefined();
  });

  it('lists customers with received totals including customer-account payments', async () => {
    const { app, customers } = await seed();
    const all = await get<{
      items: {
        id: string;
        name: string;
        receivedAmountMinor: string;
        outstandingAmountMinor: string;
        invoiceCount: number;
      }[];
      total: number;
      totals: { receivedAmountMinor: string; outstandingAmountMinor: string };
    }>(app, '/v1/operator/customers');
    expect(all.statusCode).toBe(200);
    expect(all.body.total).toBe(3);
    expect(all.body.totals).toEqual({
      receivedAmountMinor: (BigInt(MAX_I128) + 3351n).toString(),
      outstandingAmountMinor: '500',
    });
    const a = all.body.items.find((item) => item.id === customers.a.id);
    expect(a).toMatchObject({
      name: 'Zoë & Fils',
      invoiceCount: 2,
      receivedAmountMinor: '1250', // 1000 invoice + 250 customer account
      outstandingAmountMinor: '500',
    });
    const b = all.body.items.find((item) => item.id === customers.b.id);
    expect(b).toMatchObject({
      invoiceCount: 2,
      receivedAmountMinor: (BigInt(MAX_I128) + 2101n).toString(),
      outstandingAmountMinor: '0',
    });

    const searched = await get<{
      items: { id: string }[];
      total: number;
      totals: { receivedAmountMinor: string; outstandingAmountMinor: string };
    }>(app, '/v1/operator/customers?q=zo%C3%AB');
    expect(searched.body.total).toBe(1);
    expect(searched.body.items[0]?.id).toBe(customers.a.id);
    expect(searched.body.totals).toEqual({
      receivedAmountMinor: '1250',
      outstandingAmountMinor: '500',
    });

    const byRef = await get<{ items: { id: string }[] }>(app, '/v1/operator/customers?q=CRM-B');
    expect(byRef.body.items.map((item) => item.id)).toEqual([customers.b.id]);

    const literalWildcard = await get<{ total: number }>(app, '/v1/operator/customers?q=%25');
    expect(literalWildcard.body.total).toBe(0);

    const paged = await get<{
      items: { id: string }[];
      total: number;
      limit: number;
      offset: number;
    }>(app, '/v1/operator/customers?limit=1&offset=1');
    expect(paged.body).toMatchObject({ total: 3, limit: 1, offset: 1 });
    expect(paged.body.items).toHaveLength(1);
    expect(paged.body.items[0]?.id).not.toBe(all.body.items[0]?.id);
  });

  it('filters invoices by derived status and search query with exact filtered totals', async () => {
    const { app, invoices, customers } = await seed();
    const unpaid = await get<{
      items: { id: string; customerName: string }[];
      total: number;
      counts: Record<string, number>;
      totals: Record<string, string>;
    }>(app, '/v1/operator/invoices?status=unpaid');
    expect(unpaid.body.items).toEqual([
      expect.objectContaining({ id: invoices.a2.id, customerName: 'Zoë & Fils' }),
    ]);
    expect(unpaid.body.total).toBe(1);
    expect(unpaid.body.counts).toEqual({
      all: 4,
      unpaid: 1,
      partial: 0,
      paid: 1,
      overpaid: 2,
    });
    expect(unpaid.body.totals).toEqual({
      expectedAmountMinor: '500',
      receivedAmountMinor: '0',
      outstandingAmountMinor: '500',
    });

    const search = await get<{
      items: { id: string }[];
      counts: Record<string, number>;
      totals: Record<string, string>;
    }>(app, '/v1/operator/invoices?q=acme');
    expect(search.body.items.map((item) => item.id).sort()).toEqual(
      [invoices.b1.id, invoices.b2.id].sort(),
    );
    expect(search.body.counts).toEqual({
      all: 2,
      unpaid: 0,
      partial: 0,
      paid: 0,
      overpaid: 2,
    });
    expect(search.body.totals).toEqual({
      expectedAmountMinor: (BigInt(MAX_I128) + 2000n).toString(),
      receivedAmountMinor: (BigInt(MAX_I128) + 2101n).toString(),
      outstandingAmountMinor: '0',
    });

    const overpaidFirstPage = await get<{
      items: { id: string }[];
      total: number;
    }>(app, '/v1/operator/invoices?status=overpaid&limit=1&offset=0');
    expect(overpaidFirstPage.body.total).toBe(2);
    expect(overpaidFirstPage.body.items).toHaveLength(1);

    const byCustomer = await get<{ id: string }[]>(
      app,
      `/v1/invoices?customerId=${customers.a.id}`,
    );
    expect(byCustomer.body.map((invoice) => invoice.id).sort()).toEqual(
      [invoices.a1.id, invoices.a2.id].sort(),
    );
  });

  it('searches and paginates destinations with joined display fields', async () => {
    const { app, destinations } = await seed();
    const all = await get<{
      items: {
        id: string;
        customerName: string;
        invoiceReference: string | null;
      }[];
      total: number;
      counts: { invoiceLinked: number; customerOnly: number };
    }>(app, '/v1/operator/destinations?limit=2&offset=0');
    expect(all.body.total).toBe(5);
    expect(all.body.items).toHaveLength(2);
    expect(all.body.counts).toEqual({ invoiceLinked: 3, customerOnly: 2 });

    const byAddress = await get<{ items: { id: string }[] }>(
      app,
      `/v1/operator/destinations?q=${encodeURIComponent(destinations.b1.address)}`,
    );
    expect(byAddress.body.items.map((item) => item.id)).toEqual([destinations.b1.id]);

    const byInvoice = await get<{
      items: { id: string; invoiceReference: string | null; customerName: string }[];
    }>(app, '/v1/operator/destinations?q=INV-A1');
    expect(byInvoice.body.items).toEqual([
      expect.objectContaining({
        id: destinations.a1.id,
        invoiceReference: 'INV-A1',
        customerName: 'Zoë & Fils',
      }),
    ]);

    const byMuxed = await get<{ items: { id: string }[] }>(
      app,
      `/v1/operator/destinations?q=${destinations.c.muxedId}`,
    );
    expect(byMuxed.body.items.map((item) => item.id)).toEqual([destinations.c.id]);
  });

  it('filters, searches, orders, and totals payments', async () => {
    const { app, invoices, customers } = await seed();
    const all = await get<{
      items: {
        eventId: string;
        invoiceReference: string | null;
        customerName: string | null;
      }[];
      total: number;
      counts: Record<string, number>;
      filteredAmountMinor: string;
    }>(app, '/v1/operator/payments');
    expect(all.body.total).toBe(7);
    expect(all.body.items.map((item) => item.eventId)).toEqual([
      'evt-7',
      'evt-6',
      'evt-5',
      'evt-2',
      'evt-3',
      'evt-1',
      'evt-4',
    ]);
    expect(all.body.counts).toEqual({
      all: 7,
      invoice: 5,
      customer: 1,
      unmatched: 1,
    });
    expect(all.body.filteredAmountMinor).toBe((BigInt(MAX_I128) + 3428n).toString());

    const customerOnly = await get<{
      items: { eventId: string; invoiceReference: string | null }[];
      total: number;
      filteredAmountMinor: string;
    }>(app, '/v1/operator/payments?attribution=customer');
    expect(customerOnly.body.items).toEqual([
      expect.objectContaining({ eventId: 'evt-3', invoiceReference: null }),
    ]);
    expect(customerOnly.body.filteredAmountMinor).toBe('250');

    const unmatched = await get<{
      items: { eventId: string; customerName: string | null }[];
      filteredAmountMinor: string;
    }>(app, '/v1/operator/payments?attribution=unmatched');
    expect(unmatched.body.items).toEqual([
      expect.objectContaining({ eventId: 'evt-5', customerName: null }),
    ]);
    expect(unmatched.body.filteredAmountMinor).toBe('77');

    const invoiceSearch = await get<{
      items: { eventId: string }[];
      counts: Record<string, number>;
    }>(app, `/v1/operator/payments?q=INV-A1`);
    expect(invoiceSearch.body.items.map((item) => item.eventId)).toEqual(['evt-2', 'evt-1']);
    expect(invoiceSearch.body.counts).toEqual({
      all: 2,
      invoice: 2,
      customer: 0,
      unmatched: 0,
    });

    const customerSearch = await get<{ items: { eventId: string }[] }>(
      app,
      `/v1/operator/payments?q=ZO%C3%8B`,
    );
    expect(customerSearch.body.items.map((item) => item.eventId)).toEqual([
      'evt-2',
      'evt-3',
      'evt-1',
    ]);

    const txSearch = await get<{ items: { eventId: string }[] }>(
      app,
      '/v1/operator/payments?q=TX-HASH-0004',
    );
    expect(txSearch.body.items.map((item) => item.eventId)).toEqual(['evt-4']);

    const paged = await get<{
      items: { eventId: string }[];
      limit: number;
      offset: number;
      total: number;
      counts: Record<string, number>;
      filteredAmountMinor: string;
    }>(app, '/v1/operator/payments?attribution=invoice&limit=2&offset=1');
    expect(paged.body).toMatchObject({ limit: 2, offset: 1, total: 5 });
    expect(paged.body.items.map((item) => item.eventId)).toEqual(['evt-6', 'evt-2']);
    expect(paged.body.counts.all).toBe(7);
    expect(invoices.b2.id).toBeDefined();
    expect(customers.a.id).toBeDefined();
  });

  it('validates query parameters without echoing input', async () => {
    const { app } = await seed();
    for (const url of [
      '/v1/operator/customers?limit=0',
      '/v1/operator/customers?limit=101',
      '/v1/operator/customers?offset=1000001',
      '/v1/operator/customers?q=' + 'x'.repeat(101),
      '/v1/operator/invoices?status=unknown',
      '/v1/operator/payments?attribution=other',
      '/v1/operator/payments?limit=1&limit=2',
      '/v1/invoices?customerId=not-a-uuid',
    ]) {
      const response = await get<{ error: { code: string } }>(app, url);
      expect(response.statusCode).toBe(400);
      expect(response.body.error.code).toBe('validation_error');
      expect(response.raw).not.toContain('unknown');
    }
  });

  it('narrows invoices, addresses and payments to one customer', async () => {
    const { app, customers, invoices, destinations } = await seed();
    const of = (path: string, query = '') =>
      get<{ items: { id: string; eventId: string }[]; counts: object; totals: object }>(
        app,
        `/v1/operator/${path}?customerId=${customers.a.id}${query}`,
      );

    const listed = (await of('invoices')).body;
    expect(listed).toMatchObject({
      total: 2,
      counts: { all: 2, unpaid: 1, paid: 1 },
      totals: { expectedAmountMinor: '1500', receivedAmountMinor: '1000' },
    });
    expect(listed.items.map(({ id }) => id)).toEqual([invoices.a2.id, invoices.a1.id]);
    expect((await of('invoices', '&status=paid&q=inv-a')).body).toMatchObject({
      total: 1,
      items: [{ id: invoices.a1.id }],
    });
    expect((await of('destinations')).body).toMatchObject({
      counts: { invoiceLinked: 1, customerOnly: 1 },
      items: [{ id: destinations.a2.id }, { id: destinations.a1.id }],
    });
    expect((await of('payments', '&limit=2')).body).toMatchObject({
      total: 3,
      counts: { all: 3, invoice: 2, customer: 1, unmatched: 0 },
      filteredAmountMinor: '1250',
      items: [{ eventId: 'evt-2' }, { eventId: 'evt-3' }],
    });

    for (const path of ['invoices', 'destinations', 'payments', 'customers/nope']) {
      const bad = await get(app, `/v1/operator/${path}?customerId=nope`);
      expect(bad).toMatchObject({ statusCode: 400, body: { error: { code: 'validation_error' } } });
    }
  });

  it('gives one customer the same numbers as the list', async () => {
    const { app, customers } = await seed();
    const { body } = await get<{ items: { id: string }[] }>(app, '/v1/operator/customers');
    for (const customer of body.items) {
      expect((await get(app, `/v1/operator/customers/${customer.id}`)).body).toEqual(customer);
    }
    expect(body.items).toHaveLength(Object.keys(customers).length);

    const missing = '00000000-0000-4000-8000-999999999999';
    expect(await get(app, `/v1/operator/customers/${missing}`)).toMatchObject({
      statusCode: 404,
      body: { error: { code: 'customer_not_found' } },
    });
  });

  it('shows new invoices, payments and refunds at once', async () => {
    const { app, database, customers } = await seed();
    const outstanding = async () =>
      (
        await get<{ outstandingAmountMinor: string }>(
          app,
          `/v1/operator/customers/${customers.a.id}`,
        )
      ).body.outstandingAmountMinor;
    expect(await outstanding()).toBe('500');

    const invoice = await post<{ id: string }>(app, '/v1/invoices', {
      customerId: customers.a.id,
      reference: 'INV-A3',
      amountMinor: '40',
    });
    expect(await outstanding()).toBe('540');

    const destination = await post<{ id: string; muxedId: string }>(app, '/v1/destinations', {
      invoiceId: invoice.id,
    });
    const row = {
      contractId: TEST_CONTRACT_ID,
      assetContractId: TEST_ASSET_CONTRACT_ID,
      amountMinor: '40',
      txHash: 'tx-hash-0008',
      ledger: 110,
      eventLedgerClosedAt: '2026-12-16T12:10:00.000Z',
      ingestedAt: '2026-12-16T12:10:00.000Z',
    };
    database.db
      .insert(chainPayments)
      .values({
        ...row,
        eventId: 'evt-8',
        muxedId: destination.muxedId,
        destinationId: destination.id,
        fromAddress: 'G',
        transactionIndex: 0,
        operationIndex: 0,
        paymentRef: 'ref-8',
      })
      .run();
    expect(await outstanding()).toBe('500');

    database.db
      .insert(refunds)
      .values({ ...row, eventId: 'evt-9', paymentRef: 'ref-8', toAddress: 'G', amountMinor: '15' })
      .run();
    expect(await outstanding()).toBe('515');
  });

  it('exports every matching row, with refunds, whatever the page size', async () => {
    const { app, database, customers } = await seed();
    database.sqlite
      .prepare("UPDATE chain_payments SET payment_ref = 'ref-2' WHERE event_id = 'evt-2'")
      .run();
    database.db
      .insert(refunds)
      .values({
        eventId: 'refund-2',
        contractId: TEST_CONTRACT_ID,
        assetContractId: TEST_ASSET_CONTRACT_ID,
        paymentRef: 'ref-2',
        toAddress: 'G',
        amountMinor: '600',
        txHash: 'tx-refund',
        ledger: 105,
        eventLedgerClosedAt: '2026-12-16T12:00:00.000Z',
        ingestedAt: '2026-12-16T12:00:00.000Z',
      })
      .run();

    const payments = await get<{
      items: { eventId: string; refundedAmountMinor: string | null }[];
      total: number;
    }>(
      app,
      `/v1/operator/payments/export?customerId=${customers.a.id}&attribution=invoice&limit=1`,
    );
    expect(payments.body.total).toBe(2);
    expect(
      payments.body.items.map(({ eventId, refundedAmountMinor }) => [eventId, refundedAmountMinor]),
    ).toEqual([
      ['evt-2', '600'],
      ['evt-1', null],
    ]);

    const open = await get<{ items: { reference: string }[] }>(
      app,
      '/v1/operator/invoices/export?status=paid&limit=1',
    );
    expect(open.body.items.length).toBe(0);
    const unknown = await get(app, '/v1/operator/invoices/export?status=lost');
    expect(unknown.statusCode).toBe(400);
  });

  it('takes % and _ in a search literally', async () => {
    const { app } = await seed();
    for (const q of ['%25', '_', '%5C', 'tx%25']) {
      for (const path of ['payments', 'destinations', 'invoices']) {
        const { body } = await get<{ total: number }>(app, `/v1/operator/${path}?q=${q}`);
        expect(body.total, `${path} ${q}`).toBe(0);
      }
    }
    const { body } = await get(app, '/v1/operator/payments?q=TX-HASH-0003');
    expect(body).toMatchObject({ total: 1, items: [{ eventId: 'evt-3' }] });
  });
});
