import { parseUint64, type Uint64String } from '@muxledger/domain';
import { afterEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import {
  TEST_API_ACCESS_TOKEN,
  TEST_ASSET_CONTRACT_ID,
  TEST_CONTRACT_ID,
  makeTestEnv,
  makeTestRuntime,
  migratedTestDatabase,
  testLogger,
} from './helpers.js';

const apps: ReturnType<typeof buildApp>[] = [];
const AUTH_HEADERS = { authorization: `Bearer ${TEST_API_ACCESS_TOKEN}` };
const CREATED_AT = '2026-12-16T12:00:00.000Z';
const W_SEVEN = 'WAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAAA4ADC';
const W_EIGHT = 'WAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAABDX4A';

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

function makeProductApp(runtime = makeTestRuntime()) {
  const env = makeTestEnv();
  const app = buildApp({
    config: env,
    logger: testLogger(env),
    database: migratedTestDatabase(),
    runtime,
  });
  apps.push(app);
  return app;
}

async function createCustomer(
  app: ReturnType<typeof buildApp>,
  name = 'Acme',
  externalRef?: string,
) {
  return app.inject({
    method: 'POST',
    url: '/v1/customers',
    headers: AUTH_HEADERS,
    payload: { name, ...(externalRef === undefined ? {} : { externalRef }) },
  });
}

async function createInvoice(
  app: ReturnType<typeof buildApp>,
  customerId: string,
  reference = 'INV-001',
  amountMinor = '1000',
) {
  return app.inject({
    method: 'POST',
    url: '/v1/invoices',
    headers: AUTH_HEADERS,
    payload: { customerId, reference, amountMinor },
  });
}

describe('POST /v1/customers and GET /v1/customers/:id', () => {
  it('creates and retrieves a customer with exact fields', async () => {
    const app = makeProductApp();

    const created = await createCustomer(app, 'Acme Corp', 'crm-123');

    expect(created.statusCode).toBe(201);
    const customer = created.json<Record<string, unknown>>();
    expect(customer).toEqual({
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Acme Corp',
      externalRef: 'crm-123',
      createdAt: CREATED_AT,
    });

    const fetched = await app.inject({
      method: 'GET',
      url: `/v1/customers/${String(customer.id)}`,
      headers: AUTH_HEADERS,
    });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json()).toEqual(customer);
  });

  it('defaults externalRef to null and trims string inputs', async () => {
    const app = makeProductApp();

    const response = await createCustomer(app, '  Acme  ');

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ name: 'Acme', externalRef: null });
  });

  it('returns 409 for duplicate external references and 400 for invalid input', async () => {
    const app = makeProductApp();
    expect((await createCustomer(app, 'One', 'same-ref')).statusCode).toBe(201);

    const duplicate = await createCustomer(app, 'Two', 'same-ref');
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ error: { code: 'customer_exists' } });

    for (const payload of [{}, { name: '' }, { name: '   ' }, { name: 'x'.repeat(201) }]) {
      const response = await app.inject({
        method: 'POST',
        url: '/v1/customers',
        headers: AUTH_HEADERS,
        payload,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'validation_error' } });
    }
  });

  it('returns 404 for unknown customers and 400 for malformed ids', async () => {
    const app = makeProductApp();

    const missing = await app.inject({
      method: 'GET',
      url: '/v1/customers/00000000-0000-4000-8000-000000000099',
      headers: AUTH_HEADERS,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'customer_not_found' } });

    const malformed = await app.inject({
      method: 'GET',
      url: '/v1/customers/not-a-uuid',
      headers: AUTH_HEADERS,
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json()).toMatchObject({ error: { code: 'validation_error' } });
  });
});

describe('POST /v1/invoices with issueAddress', () => {
  const post = (app: ReturnType<typeof buildApp>, payload: object) =>
    app.inject({ method: 'POST', url: '/v1/invoices', headers: AUTH_HEADERS, payload });

  it('creates the invoice and its address in one request', async () => {
    const app = makeProductApp();
    const customerId = (await createCustomer(app)).json<{ id: string }>().id;
    const response = await post(app, {
      customerId,
      reference: 'INV-001',
      amountMinor: '1000',
      issueAddress: true,
    });

    expect(response.statusCode).toBe(201);
    const { id, destination } = response.json<{ id: string; destination: { id: string } }>();
    expect(destination).toMatchObject({ invoiceId: id, customerId, address: W_SEVEN });
    const stored = await app.inject({
      url: `/v1/destinations/${destination.id}`,
      headers: AUTH_HEADERS,
    });
    expect(stored.json()).toEqual(destination);
  });

  it('keeps nothing when no address can be issued', async () => {
    // The generator only ever returns 7, which the first invoice takes.
    const app = makeProductApp();
    const customerId = (await createCustomer(app)).json<{ id: string }>().id;
    const input = { customerId, amountMinor: '1000', issueAddress: true };
    expect((await post(app, { ...input, reference: 'INV-001' })).statusCode).toBe(201);

    const failed = await post(app, { ...input, reference: 'INV-002' });
    expect(failed.statusCode).toBe(500);
    expect(failed.json()).toMatchObject({ error: { code: 'destination_allocation_failed' } });
    const retried = await post(app, { ...input, reference: 'INV-002', issueAddress: false });
    expect(retried.statusCode).toBe(201);
    expect(retried.json()).not.toHaveProperty('destination');
  });

  it('rejects a flag that is not a boolean', async () => {
    const app = makeProductApp();
    const customerId = (await createCustomer(app)).json<{ id: string }>().id;
    const response = await post(app, {
      customerId,
      reference: 'INV-001',
      amountMinor: '1',
      issueAddress: 'yes',
    });
    expect(response.statusCode).toBe(400);
  });
});

describe('POST /v1/invoices and GET /v1/invoices/:id', () => {
  it('creates and retrieves an invoice with the configured asset and exact amount strings', async () => {
    const app = makeProductApp();
    const customer = (await createCustomer(app)).json<{ id: string }>();
    const maxAmount = '170141183460469231731687303715884105727';

    const created = await createInvoice(app, customer.id, '  INV-001  ', maxAmount);

    expect(created.statusCode).toBe(201);
    const invoice = created.json<Record<string, unknown>>();
    expect(invoice).toEqual({
      id: '00000000-0000-4000-8000-000000000002',
      customerId: customer.id,
      reference: 'INV-001',
      assetContractId: TEST_ASSET_CONTRACT_ID,
      amountMinor: maxAmount,
      createdAt: CREATED_AT,
    });

    const fetched = await app.inject({
      method: 'GET',
      url: `/v1/invoices/${String(invoice.id)}`,
      headers: AUTH_HEADERS,
    });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json()).toEqual({
      ...invoice,
      paidAmountMinor: '0',
      outstandingAmountMinor: maxAmount,
      status: 'unpaid',
    });
  });

  it('rejects invalid amounts, missing customers, and duplicate references', async () => {
    const app = makeProductApp();
    const customer = (await createCustomer(app)).json<{ id: string }>();

    for (const amountMinor of [
      '0',
      '01',
      '-1',
      '+1',
      '1.5',
      '1e3',
      ' 1',
      '170141183460469231731687303715884105728',
      '',
      1000,
    ]) {
      const response = await createInvoice(
        app,
        customer.id,
        'INV-BAD',
        amountMinor as unknown as string,
      );
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'validation_error' } });
    }

    const missingCustomer = await createInvoice(
      app,
      '00000000-0000-4000-8000-000000000099',
      'INV-MISSING',
    );
    expect(missingCustomer.statusCode).toBe(404);
    expect(missingCustomer.json()).toMatchObject({ error: { code: 'customer_not_found' } });

    expect((await createInvoice(app, customer.id, 'INV-DUP')).statusCode).toBe(201);
    const duplicate = await createInvoice(app, customer.id, 'INV-DUP');
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ error: { code: 'invoice_exists' } });
  });

  it('validates reference length and customer id format', async () => {
    const app = makeProductApp();
    const customer = (await createCustomer(app)).json<{ id: string }>();

    for (const payload of [
      { customerId: 'not-a-uuid', reference: 'INV-1', amountMinor: '1' },
      { customerId: customer.id, reference: '', amountMinor: '1' },
      { customerId: customer.id, reference: 'x'.repeat(101), amountMinor: '1' },
    ]) {
      const response = await app.inject({
        method: 'POST',
        url: '/v1/invoices',
        headers: AUTH_HEADERS,
        payload,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'validation_error' } });
    }
  });
});

describe('POST /v1/destinations and GET /v1/destinations/:id', () => {
  it('issues an immutable CAP-84 destination for a customer and retrieves it', async () => {
    const app = makeProductApp();
    const customer = (await createCustomer(app)).json<{ id: string }>();

    const created = await app.inject({
      method: 'POST',
      url: '/v1/destinations',
      headers: AUTH_HEADERS,
      payload: { customerId: customer.id },
    });

    expect(created.statusCode).toBe(201);
    const destination = created.json<Record<string, unknown>>();
    expect(destination).toEqual({
      id: '00000000-0000-4000-8000-000000000002',
      contractId: TEST_CONTRACT_ID,
      muxedId: '7',
      address: W_SEVEN,
      customerId: customer.id,
      invoiceId: null,
      createdAt: CREATED_AT,
    });

    const fetched = await app.inject({
      method: 'GET',
      url: `/v1/destinations/${String(destination.id)}`,
      headers: AUTH_HEADERS,
    });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json()).toEqual(destination);
  });

  it('associates an invoice destination and derives its customer', async () => {
    const app = makeProductApp();
    const customer = (await createCustomer(app)).json<{ id: string }>();
    const invoice = (await createInvoice(app, customer.id, 'INV-001', '5000')).json<{
      id: string;
    }>();

    const created = await app.inject({
      method: 'POST',
      url: '/v1/destinations',
      headers: AUTH_HEADERS,
      payload: { invoiceId: invoice.id },
    });

    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      customerId: customer.id,
      invoiceId: invoice.id,
      muxedId: '7',
      address: W_SEVEN,
      contractId: TEST_CONTRACT_ID,
    });
  });

  it('rejects missing associations, unknown references, and mismatched customer/invoice', async () => {
    const app = makeProductApp();
    const customerA = (await createCustomer(app, 'A')).json<{ id: string }>();
    const customerB = (await createCustomer(app, 'B')).json<{ id: string }>();
    const invoiceA = (await createInvoice(app, customerA.id, 'INV-A', '500')).json<{
      id: string;
    }>();

    for (const payload of [{}, { customerId: 'not-a-uuid' }, { invoiceId: 'not-a-uuid' }]) {
      const response = await app.inject({
        method: 'POST',
        url: '/v1/destinations',
        headers: AUTH_HEADERS,
        payload,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'validation_error' } });
    }

    const missingCustomer = await app.inject({
      method: 'POST',
      url: '/v1/destinations',
      headers: AUTH_HEADERS,
      payload: { customerId: '00000000-0000-4000-8000-000000000099' },
    });
    expect(missingCustomer.statusCode).toBe(404);
    expect(missingCustomer.json()).toMatchObject({ error: { code: 'customer_not_found' } });

    const missingInvoice = await app.inject({
      method: 'POST',
      url: '/v1/destinations',
      headers: AUTH_HEADERS,
      payload: { invoiceId: '00000000-0000-4000-8000-000000000099' },
    });
    expect(missingInvoice.statusCode).toBe(404);
    expect(missingInvoice.json()).toMatchObject({ error: { code: 'invoice_not_found' } });

    const mismatch = await app.inject({
      method: 'POST',
      url: '/v1/destinations',
      headers: AUTH_HEADERS,
      payload: { customerId: customerB.id, invoiceId: invoiceA.id },
    });
    expect(mismatch.statusCode).toBe(409);
    expect(mismatch.json()).toMatchObject({ error: { code: 'customer_invoice_mismatch' } });
  });

  it('retries muxed-id collisions deterministically', async () => {
    const generated: Uint64String[] = [parseUint64('7'), parseUint64('7'), parseUint64('8')];
    let index = 0;
    const app = makeProductApp(
      makeTestRuntime({
        generateMuxedId: () => generated[index++] ?? parseUint64('9'),
      }),
    );
    const customer = (await createCustomer(app)).json<{ id: string }>();

    const first = await app.inject({
      method: 'POST',
      url: '/v1/destinations',
      headers: AUTH_HEADERS,
      payload: { customerId: customer.id },
    });
    const second = await app.inject({
      method: 'POST',
      url: '/v1/destinations',
      headers: AUTH_HEADERS,
      payload: { customerId: customer.id },
    });

    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({ muxedId: '7', address: W_SEVEN });
    expect(second.statusCode).toBe(201);
    expect(second.json()).toMatchObject({ muxedId: '8', address: W_EIGHT });
    expect(second.json<{ id: string }>().id).not.toBe(first.json<{ id: string }>().id);
  });

  it('fails closed after exhausting muxed-id retries', async () => {
    const app = makeProductApp(makeTestRuntime({ generateMuxedId: () => parseUint64('7') }));
    const customer = (await createCustomer(app)).json<{ id: string }>();

    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/v1/destinations',
          headers: AUTH_HEADERS,
          payload: { customerId: customer.id },
        })
      ).statusCode,
    ).toBe(201);

    const exhausted = await app.inject({
      method: 'POST',
      url: '/v1/destinations',
      headers: AUTH_HEADERS,
      payload: { customerId: customer.id },
    });
    expect(exhausted.statusCode).toBe(500);
    expect(exhausted.json()).toMatchObject({
      error: { code: 'destination_allocation_failed' },
    });
  });
});
