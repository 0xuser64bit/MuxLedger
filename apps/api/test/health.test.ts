import { afterEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import type { DatabaseClient } from '../src/db/client.js';
import { makeTestEnv, migratedTestDatabase, testLogger } from './helpers.js';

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

describe('GET /health', () => {
  it('returns a stable liveness envelope without touching external services', async () => {
    const app = makeApp();

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('application/json');
    expect(response.headers['x-request-id']).toEqual(expect.any(String));
    expect(response.json()).toEqual({ status: 'ok', service: 'muxledger-api' });
  });

  it('does not expose product routes or an accidental catch-all', async () => {
    const app = makeApp();

    for (const url of ['/accounts', '/reconciliations', '/does-not-exist']) {
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(404);
    }

    const unknownApiRoute = await app.inject({ method: 'GET', url: '/v1/accounts' });
    expect(unknownApiRoute.statusCode).toBe(404);
  });
});

describe('GET /ready', () => {
  it('returns ready when the database answers SELECT 1', async () => {
    const app = makeApp();

    const response = await app.inject({ method: 'GET', url: '/ready' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ready', checks: { database: 'ok' } });
  });

  it('returns a generic 503 and logs server-side when the database check fails', async () => {
    const env = makeTestEnv({ LOG_LEVEL: 'info' });
    const realDatabase = migratedTestDatabase();
    const logs: string[] = [];
    const database: DatabaseClient = {
      ...realDatabase,
      ping(): void {
        throw new Error('sqlite-internal-detail-that-must-not-leak');
      },
    };
    const app = buildApp({ config: env, logger: testLogger(env, logs), database });
    apps.push(app);

    const response = await app.inject({ method: 'GET', url: '/ready' });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'not_ready', checks: { database: 'error' } });
    expect(response.body).not.toContain('sqlite-internal-detail-that-must-not-leak');
    expect(logs.join('')).toContain('readiness.failed');
  });
});
