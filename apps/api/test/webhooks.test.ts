import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import type { DatabaseClient } from '../src/db/client.js';
import {
  RETRY_DELAYS_MS,
  WebhookDispatcher,
  enqueueWebhook,
  listWebhookDeliveries,
} from '../src/modules/webhooks/service.js';
import { isWebhookSecret, signWebhook } from '../src/modules/webhooks/signature.js';
import { TEST_API_ACCESS_TOKEN, makeTestEnv, migratedTestDatabase, testLogger } from './helpers.js';

const SECRET = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw';

describe('webhook signatures', () => {
  it('match the Standard Webhooks reference vector', () => {
    expect(
      signWebhook(SECRET, {
        id: 'msg_p5jXN8AQM9LWM0D4loKWxJek',
        timestamp: 1614265330,
        body: '{"test": 2432232314}',
      }),
    ).toBe('v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=');
  });

  it('require a whsec_ secret with enough entropy', () => {
    expect(isWebhookSecret(SECRET)).toBe(true);
    for (const value of ['', 'MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw', 'whsec_c2hvcnQ=', 'whsec_!!']) {
      expect(isWebhookSecret(value)).toBe(false);
    }
    expect(() => makeTestEnv({ WEBHOOK_URL: 'https://example.test/hook' })).toThrow(
      'WEBHOOK_SECRET',
    );
    expect(() =>
      makeTestEnv({ WEBHOOK_URL: 'http://example.test/hook', WEBHOOK_SECRET: SECRET }),
    ).toThrow('WEBHOOK_URL');
  });
});

describe('WebhookDispatcher', () => {
  let database: DatabaseClient;
  let now: Date;
  let respond: () => Promise<Response>;
  let requests: { url: string; init: RequestInit }[];
  let dispatcher: WebhookDispatcher;

  beforeEach(() => {
    database = migratedTestDatabase();
    now = new Date('2026-12-23T00:00:00.000Z');
    requests = [];
    respond = async () => new Response(null, { status: 204 });
    dispatcher = new WebhookDispatcher({
      database,
      logger: testLogger(makeTestEnv()),
      url: 'https://example.test/hook',
      secret: SECRET,
      now: () => now,
      fetch: async (url, init) => {
        requests.push({ url: String(url), init: init ?? {} });
        return respond();
      },
    });
    database.db.transaction((tx) =>
      enqueueWebhook(tx, 'payment.received', { amountMinor: '1' }, now.toISOString()),
    );
  });

  afterEach(() => {
    database.close();
  });

  it('delivers a signed event once', async () => {
    await dispatcher.deliverDue();
    await dispatcher.deliverDue();

    expect(requests).toHaveLength(1);
    const { headers, body, redirect } = requests[0]?.init as RequestInit & {
      headers: Record<string, string>;
      body: string;
    };
    expect(headers['webhook-signature']).toBe(
      signWebhook(SECRET, {
        id: headers['webhook-id'] ?? '',
        timestamp: Number(headers['webhook-timestamp']),
        body,
      }),
    );
    expect(redirect).toBe('manual');
    expect(listWebhookDeliveries(database)).toMatchObject([
      { status: 'delivered', attempts: 1, lastResponse: '204' },
    ]);
  });

  it('keeps the order of events queued at the same moment', async () => {
    const types = ['invoice.paid', 'payment.refunded', 'invoice.paid'] as const;
    database.db.transaction((tx) => {
      for (const type of types) {
        enqueueWebhook(tx, type, {}, now.toISOString());
      }
    });
    await dispatcher.deliverDue();

    const expected = ['payment.received', ...types];
    expect(
      requests.map(({ init }) => (JSON.parse(String(init.body)) as { type: string }).type),
    ).toEqual(expected);
    expect(listWebhookDeliveries(database).map(({ eventType }) => eventType)).toEqual(
      expected.toReversed(),
    );
  });

  it('retries with the same id until the receiver recovers', async () => {
    respond = async () => new Response(null, { status: 503 });
    await dispatcher.deliverDue();
    await dispatcher.deliverDue();
    expect(requests).toHaveLength(1);

    now = new Date(now.getTime() + (RETRY_DELAYS_MS[0] ?? 0));
    respond = async () => new Response(null, { status: 200 });
    await dispatcher.deliverDue();

    const ids = requests.map(({ init }) => (init.headers as Record<string, string>)['webhook-id']);
    expect(ids[1]).toBe(ids[0]);
    expect(listWebhookDeliveries(database)).toMatchObject([{ status: 'delivered', attempts: 2 }]);
  });

  it('believes the status even if the connection breaks after it', async () => {
    const body = new ReadableStream({
      cancel: () => {
        throw new TypeError('terminated');
      },
    });
    respond = async () => new Response(body, { status: 200 });
    await dispatcher.deliverDue();
    expect(listWebhookDeliveries(database)).toMatchObject([
      { status: 'delivered', lastResponse: '200' },
    ]);
  });

  it('gives up after the last retry', async () => {
    respond = async () => {
      throw new TypeError('connection refused');
    };
    for (const delay of [...RETRY_DELAYS_MS, 0]) {
      await dispatcher.deliverDue();
      now = new Date(now.getTime() + delay);
    }
    await dispatcher.deliverDue();
    expect(requests).toHaveLength(RETRY_DELAYS_MS.length + 1);
    expect(listWebhookDeliveries(database)).toMatchObject([
      { status: 'failed', lastResponse: 'network_error' },
    ]);
  });

  describe('over HTTP', () => {
    const headers = { authorization: `Bearer ${TEST_API_ACCESS_TOKEN}` };
    const open = (env: Record<string, string>) => {
      const config = makeTestEnv(env);
      return buildApp({
        config,
        logger: testLogger(config),
        database,
        runtime: { now: () => now },
      });
    };
    const configured = { WEBHOOK_URL: 'https://example.test/hook', WEBHOOK_SECRET: SECRET };
    const firstId = () => listWebhookDeliveries(database)[0]?.id ?? '';
    const fail = async () => {
      respond = async () => new Response(null, { status: 500 });
      for (const delay of [...RETRY_DELAYS_MS, 0]) {
        await dispatcher.deliverDue();
        now = new Date(now.getTime() + delay);
      }
    };

    it('lists by status and counts every status', async () => {
      await fail();
      database.db.transaction((tx) => enqueueWebhook(tx, 'invoice.paid', {}, now.toISOString()));
      const app = open(configured);
      const response = await app.inject({
        url: '/v1/webhooks/deliveries?status=failed&limit=1',
        headers,
      });
      expect(response.json()).toMatchObject({
        enabled: true,
        counts: { pending: 1, delivered: 0, failed: 1 },
        items: [{ eventType: 'payment.received', status: 'failed', attempts: 8 }],
      });
      expect(response.json<{ items: unknown[] }>().items).toHaveLength(1);
      const invalid = await app.inject({ url: '/v1/webhooks/deliveries?status=lost', headers });
      expect(invalid.statusCode).toBe(400);
    });

    it('sends a failed delivery again under the same id', async () => {
      await fail();
      const url = `/v1/webhooks/deliveries/${firstId()}/retry`;
      const app = open(configured);
      const first = await app.inject({ method: 'POST', url, headers });
      expect(first.statusCode).toBe(200);
      expect(first.json()).toMatchObject({ status: 'pending', attempts: 0 });
      const again = await app.inject({ method: 'POST', url, headers });
      expect(again.statusCode).toBe(409);

      respond = async () => new Response(null, { status: 200 });
      await dispatcher.deliverDue();
      expect(listWebhookDeliveries(database)).toMatchObject([
        { id: firstId(), status: 'delivered', attempts: 1 },
      ]);
    });

    it('refuses unknown deliveries, and any retry that nothing would send', async () => {
      await fail();
      const unknown = await open(configured).inject({
        method: 'POST',
        url: '/v1/webhooks/deliveries/msg_unknown/retry',
        headers,
      });
      expect(unknown.statusCode).toBe(404);
      const disabled = await open({}).inject({
        method: 'POST',
        url: `/v1/webhooks/deliveries/${firstId()}/retry`,
        headers,
      });
      expect(disabled.json()).toMatchObject({ error: { code: 'webhooks_disabled' } });
      expect(listWebhookDeliveries(database)).toMatchObject([{ status: 'failed' }]);
    });
  });
});
