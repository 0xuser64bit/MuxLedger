import type { InjectOptions } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import type { DatabaseClient } from '../src/db/client.js';
import { seedDemoData } from '../src/db/demo-seed.js';
import { webhookDeliveries } from '../src/db/schema.js';
import { TEST_API_ACCESS_TOKEN, makeTestEnv, migratedTestDatabase, testLogger } from './helpers.js';
import { documented, openapi } from './openapi.js';

const INVOICE = 'fe9db98f-f745-4f98-98d0-e3c3fd0c9e30';
const CUSTOMER = '0e2468ab-29e9-4ba3-80d9-d6c053bc3b4f';
const DELIVERY = 'msg_10000000-0000-4000-8000-000000000001';
const UNKNOWN = '10000000-0000-4000-8000-00000000dead';

describe('docs/openapi.json', () => {
  let app: ReturnType<typeof buildApp>;
  let database: DatabaseClient;
  let routes: string[];

  beforeEach(async () => {
    database = migratedTestDatabase();
    seedDemoData(database);
    const failedAt = '2026-12-23T07:27:40.000Z';
    database.db
      .insert(webhookDeliveries)
      .values({
        id: DELIVERY,
        eventType: 'invoice.paid',
        payload: '{}',
        status: 'failed',
        attempts: 8,
        nextAttemptAt: failedAt,
        lastResponse: '500',
        createdAt: failedAt,
      })
      .run();
    const env = makeTestEnv({
      WEBHOOK_URL: 'https://example.test/hook',
      WEBHOOK_SECRET: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw',
    });
    app = buildApp({ config: env, logger: testLogger(env), database });
    routes = [];
    app.addHook('onRoute', ({ method, url }) => {
      if (method !== 'HEAD') {
        routes.push(`${String(method)} ${url.replace(/:(\w+)/g, '{$1}')}`);
      }
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  /** Sends a request and checks the answer against what the reference promises for it. */
  async function check(
    method: 'GET' | 'POST',
    template: string,
    options: { id?: string; query?: string; body?: InjectOptions['payload'] } = {},
  ): Promise<number> {
    const response = await app.inject({
      method,
      url: template.replace('{id}', options.id ?? '') + (options.query ?? ''),
      headers: { authorization: `Bearer ${TEST_API_ACCESS_TOKEN}` },
      ...(options.body === undefined ? {} : { payload: options.body }),
    });
    const described =
      openapi.paths[template]?.[method.toLowerCase()]?.responses[response.statusCode];
    expect(described, `${method} ${template} answers ${response.statusCode}`).toBeDefined();
    const result = documented(described).safeParse(response.json());
    expect(result.error?.issues ?? [], `${method} ${template}`).toEqual([]);
    if (response.statusCode >= 400) {
      const { code } = response.json<{ error: { code: string } }>().error;
      expect(described?.description).toContain(`\`${code}\``);
    }
    return response.statusCode;
  }

  it('lists every route and no others', () => {
    const listed = Object.entries(openapi.paths).flatMap(([path, operations]) =>
      Object.keys(operations).map((method) => `${method.toUpperCase()} ${path}`),
    );
    expect(listed.toSorted()).toEqual(routes.toSorted());
  });

  it('says which routes need the token', async () => {
    for (const [path, operations] of Object.entries(openapi.paths)) {
      for (const [method, operation] of Object.entries(operations)) {
        const { statusCode } = await app.inject({
          method: method.toUpperCase() as 'GET' | 'POST',
          url: path.replace('{id}', INVOICE),
        });
        const isPublic = operation.security?.length === 0;
        expect(statusCode === 401, `${method} ${path}`).toBe(!isPublic);
      }
    }
  });

  it('describes every successful read', async () => {
    const destination = await app.inject({
      url: '/v1/destinations',
      headers: { authorization: `Bearer ${TEST_API_ACCESS_TOKEN}` },
    });
    const ids: Readonly<Record<string, string>> = {
      '/v1/customers/{id}': CUSTOMER,
      '/v1/operator/customers/{id}': CUSTOMER,
      '/v1/destinations/{id}': destination.json<{ id: string }[]>()[0]?.id ?? '',
    };
    for (const [path, operations] of Object.entries(openapi.paths)) {
      // Metrics are text; monitoring.test.ts covers them.
      if (operations.get && path !== '/v1/metrics') {
        expect(await check('GET', path, { id: ids[path] ?? INVOICE }), path).toBe(200);
      }
    }
  });

  it('describes every write', async () => {
    const reference = 'INV-DOC';
    const invoice = { customerId: CUSTOMER, reference, amountMinor: '125000000' };
    expect(await check('POST', '/v1/customers', { body: { name: 'Doc Ltd' } })).toBe(201);
    expect(await check('POST', '/v1/invoices', { body: { ...invoice, issueAddress: true } })).toBe(
      201,
    );
    expect(
      await check('POST', '/v1/invoices', { body: { ...invoice, reference: 'INV-DOC-2' } }),
    ).toBe(201);
    expect(await check('POST', '/v1/destinations', { body: { customerId: CUSTOMER } })).toBe(201);
    const retry = '/v1/webhooks/deliveries/{id}/retry';
    expect(await check('POST', retry, { id: DELIVERY })).toBe(200);

    // The same calls again, and with things that do not exist.
    expect(await check('POST', '/v1/invoices', { body: invoice })).toBe(409);
    expect(await check('POST', retry, { id: DELIVERY })).toBe(409);
    expect(await check('POST', retry, { id: 'msg_none' })).toBe(404);
    expect(
      await check('POST', '/v1/customers', { body: { name: 'Again', externalRef: 'crm-1042' } }),
    ).toBe(409);
    expect(
      await check('POST', '/v1/invoices', {
        body: { ...invoice, customerId: UNKNOWN, reference: 'INV-DOC-3' },
      }),
    ).toBe(404);
    expect(
      await check('POST', '/v1/destinations', {
        body: { customerId: UNKNOWN, invoiceId: INVOICE },
      }),
    ).toBe(409);
  });

  it('names every filter a list accepts', async () => {
    const filters = ['customerId', 'invoiceId', 'destinationId', 'status', 'attribution', 'q'];
    filters.push('unmatched', 'limit', 'offset');
    for (const [path, { get }] of Object.entries(openapi.paths)) {
      if (!get || !path.startsWith('/v1') || path === '/v1/metrics') {
        continue;
      }
      const documentedNames = (get.parameters ?? []).map(({ name }) => name);
      for (const name of filters.filter((each) => !documentedNames.includes(each))) {
        // A route that reads the filter rejects a value this long.
        const { statusCode } = await app.inject({
          url: `${path.replace('{id}', path.includes('customers') ? CUSTOMER : INVOICE)}?${name}=${'x'.repeat(101)}`,
          headers: { authorization: `Bearer ${TEST_API_ACCESS_TOKEN}` },
        });
        expect([200, 404], `${path} reads ${name}, which is not documented`).toContain(statusCode);
      }
    }
  });

  it('describes what happens to a bad ID, a missing record and a bad filter', async () => {
    for (const [path, { get }] of Object.entries(openapi.paths)) {
      if (get?.responses['404']) {
        expect(await check('GET', path, { id: UNKNOWN }), path).toBe(404);
        expect(await check('GET', path, { id: 'nope' }), path).toBe(400);
      } else if (get?.responses['400']) {
        const [parameter] = get.parameters ?? [];
        const value = parameter?.name === 'q' ? 'x'.repeat(101) : 'nope';
        expect(await check('GET', path, { query: `?${parameter?.name}=${value}` }), path).toBe(400);
      }
    }
  });
});
