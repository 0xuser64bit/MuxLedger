import { afterEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import {
  TEST_API_ACCESS_TOKEN,
  makeTestEnv,
  makeTestRuntime,
  migratedTestDatabase,
  testLogger,
} from './helpers.js';

const apps: ReturnType<typeof buildApp>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

function makeAuthApp() {
  const logs: string[] = [];
  const env = makeTestEnv({ LOG_LEVEL: 'info' });
  const app = buildApp({
    config: env,
    logger: testLogger(env, logs),
    database: migratedTestDatabase(),
    runtime: makeTestRuntime(),
  });
  apps.push(app);
  return { app, logs };
}

describe('bearer authentication', () => {
  it.each([
    ['missing header', undefined],
    ['wrong token', 'Bearer wrong-token-0123456789abcdefghijklmnopqrstuvwxyz'],
    ['short token', 'Bearer short'],
    ['wrong scheme', `Basic ${TEST_API_ACCESS_TOKEN}`],
    ['extra spaces', `Bearer  ${TEST_API_ACCESS_TOKEN}`],
    ['token with whitespace', `Bearer ${TEST_API_ACCESS_TOKEN} extra`],
  ])('rejects %s with a safe 401 envelope', async (_label, authorization) => {
    const { app, logs } = makeAuthApp();

    const response = await app.inject({
      method: 'POST',
      url: '/v1/customers',
      headers: authorization ? { authorization } : {},
      payload: { name: 'Acme' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.headers['www-authenticate']).toBe('Bearer');
    expect(response.json()).toEqual({
      error: {
        code: 'unauthorized',
        message: 'Authentication required',
        requestId: expect.any(String),
      },
    });
    expect(response.headers['x-request-id']).toBe(
      response.json<{ error: { requestId: string } }>().error.requestId,
    );
    expect(logs.join('')).not.toContain(TEST_API_ACCESS_TOKEN);
    expect(logs.join('')).not.toContain('wrong-token');
    expect(logs.join('')).toContain('"code":"unauthorized"');
  });

  it('accepts a valid bearer token (scheme is case-insensitive)', async () => {
    const { app } = makeAuthApp();

    const response = await app.inject({
      method: 'POST',
      url: '/v1/customers',
      headers: { authorization: `bearer ${TEST_API_ACCESS_TOKEN}` },
      payload: { name: 'Acme' },
    });

    expect(response.statusCode).toBe(201);
  });

  it('does not log the access token on authorized requests', async () => {
    const { app, logs } = makeAuthApp();

    await app.inject({
      method: 'POST',
      url: '/v1/customers',
      headers: { authorization: `Bearer ${TEST_API_ACCESS_TOKEN}` },
      payload: { name: 'Acme' },
    });

    expect(logs.join('')).not.toContain(TEST_API_ACCESS_TOKEN);
  });

  it('keeps health and readiness probes public', async () => {
    const { app } = makeAuthApp();

    const health = await app.inject({ method: 'GET', url: '/health' });
    const ready = await app.inject({ method: 'GET', url: '/ready' });

    expect(health.statusCode).toBe(200);
    expect(ready.statusCode).toBe(200);
  });
});
