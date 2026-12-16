import { afterEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import { TEST_API_ACCESS_TOKEN, makeTestEnv, migratedTestDatabase, testLogger } from './helpers.js';

const apps: ReturnType<typeof buildApp>[] = [];

function makeApp() {
  const env = makeTestEnv();
  const app = buildApp({
    config: env,
    logger: testLogger(env),
    database: migratedTestDatabase(),
  });
  apps.push(app);
  return app;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('HTTP hardening', () => {
  it('sets conservative security headers on public and product responses', async () => {
    const app = makeApp();

    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    expect(health.headers['x-frame-options']).toBe('DENY');
    expect(health.headers['referrer-policy']).toBe('no-referrer');
    expect(health.headers['cache-control']).toBeUndefined();

    const unauthorized = await app.inject({ method: 'GET', url: '/v1/status' });
    expect(unauthorized.statusCode).toBe(401);
    expect(unauthorized.headers['cache-control']).toBe('no-store');
    expect(unauthorized.headers['x-content-type-options']).toBe('nosniff');

    const authorized = await app.inject({
      method: 'GET',
      url: '/v1/payments?unmatched=true',
      headers: { authorization: `Bearer ${TEST_API_ACCESS_TOKEN}` },
    });
    expect(authorized.statusCode).toBe(200);
    expect(authorized.headers['cache-control']).toBe('no-store');
  });

  it('rejects oversized request bodies with a safe error envelope', async () => {
    const app = makeApp();
    const response = await app.inject({
      method: 'POST',
      url: '/v1/customers',
      headers: { authorization: `Bearer ${TEST_API_ACCESS_TOKEN}` },
      payload: { name: 'x'.repeat(70_000) },
    });

    expect(response.statusCode).toBe(413);
    expect(response.json()).toMatchObject({
      error: {
        code: 'payload_too_large',
        message: 'Payload too large',
        requestId: expect.any(String),
      },
    });
    expect(response.body).not.toContain('xxxxxxxxxx');
  });
});
