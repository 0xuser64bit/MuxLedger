import { afterEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import { AppError } from '../src/lib/errors.js';
import { makeTestEnv, migratedTestDatabase, testLogger } from './helpers.js';

function makeLoggedApp() {
  const lines: string[] = [];
  const env = makeTestEnv({ LOG_LEVEL: 'info' });
  const app = buildApp({
    config: env,
    logger: testLogger(env, lines),
    database: migratedTestDatabase(),
  });
  return {
    app,
    logs(): string {
      return lines.join('');
    },
  };
}

const apps: ReturnType<typeof buildApp>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('centralized error handling', () => {
  it('maps unknown routes to the standard not_found envelope', async () => {
    const { app } = makeLoggedApp();
    apps.push(app);

    const response = await app.inject({ method: 'GET', url: '/does-not-exist' });

    expect(response.statusCode).toBe(404);
    const body = response.json<{ error: Record<string, unknown> }>();
    expect(body).toEqual({
      error: {
        code: 'not_found',
        message: 'Route not found',
        requestId: expect.any(String),
      },
    });
    expect(String(body.error.requestId).length).toBeGreaterThan(0);
  });

  it('preserves safe AppError status, code, and message and logs a warning', async () => {
    const { app, logs } = makeLoggedApp();
    app.get('/test/app-error', async () => {
      throw new AppError('resource_not_found', 'Resource not found', 404);
    });
    apps.push(app);

    const response = await app.inject({ method: 'GET', url: '/test/app-error' });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: {
        code: 'resource_not_found',
        message: 'Resource not found',
        requestId: expect.any(String),
      },
    });
    expect(logs()).toContain('request.failed');
    expect(logs()).toContain('"code":"resource_not_found"');
  });

  it('maps Fastify client errors such as malformed JSON to a safe 400 envelope', async () => {
    const { app, logs } = makeLoggedApp();
    app.post('/test/echo', async (request) => request.body);
    apps.push(app);

    const response = await app.inject({
      method: 'POST',
      url: '/test/echo',
      headers: { 'content-type': 'application/json' },
      payload: '{"broken":',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: {
        code: 'invalid_request',
        message: 'Invalid request',
        requestId: expect.any(String),
      },
    });
    expect(response.body).not.toContain('JSON');
    expect(response.body).not.toContain('Unexpected');
    expect(response.headers['x-request-id']).toBe(
      response.json<{ error: { requestId: string } }>().error.requestId,
    );
    expect(logs()).toContain('request.failed');
  });

  it('hides unexpected error details from clients while logging the failure server-side', async () => {
    const { app, logs } = makeLoggedApp();
    app.get('/test/unexpected-error', async () => {
      throw new Error('internal-detail-that-must-not-leak');
    });
    apps.push(app);

    const response = await app.inject({ method: 'GET', url: '/test/unexpected-error' });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      error: {
        code: 'internal_error',
        message: 'An unexpected error occurred',
        requestId: expect.any(String),
      },
    });
    expect(response.body).not.toContain('internal-detail-that-must-not-leak');
    expect(logs()).toContain('request.unhandled_error');
    expect(logs()).toContain('internal-detail-that-must-not-leak');
  });

  it('logs the route of a request without the invoice ID or the search in it', async () => {
    const { app, logs } = makeLoggedApp();
    apps.push(app);
    const id = '10000000-0000-4000-8000-000000000001';
    await app.inject({ url: `/v1/checkout/${id}` });
    await app.inject({ url: '/v1/operator/customers?q=Halcyon' });
    await app.inject({ url: `/nowhere/${id}` });

    expect(logs()).toContain('"route":"/v1/checkout/:id"');
    expect(logs()).not.toContain(id);
    expect(logs()).not.toContain('Halcyon');
  });
});
