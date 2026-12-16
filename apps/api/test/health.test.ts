import { afterEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import { createDatabase, type DatabaseHealth } from '../src/db/client.js';
import { createLogger } from '../src/lib/logger.js';

const testConfig = { NODE_ENV: 'test' as const, LOG_LEVEL: 'silent' as const };

const apps: ReturnType<typeof buildApp>[] = [];

function silentLogger() {
  return createLogger(testConfig, {
    write(): void {
      /* test sink: discard logs */
    },
  });
}

function makeMemoryDatabase(): DatabaseHealth {
  return createDatabase({ path: ':memory:' });
}

function makeApp(database: DatabaseHealth = makeMemoryDatabase()) {
  const app = buildApp({ config: testConfig, logger: silentLogger(), database });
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

    for (const url of ['/v1/accounts', '/v1/payments', '/v1/reconciliations']) {
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(404);
    }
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
    const database: DatabaseHealth = {
      ping(): void {
        throw new Error('sqlite-internal-detail-that-must-not-leak');
      },
      close(): void {
        /* fake database has no resources to close */
      },
    };
    const app = makeApp(database);

    const response = await app.inject({ method: 'GET', url: '/ready' });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'not_ready', checks: { database: 'error' } });
    expect(response.body).not.toContain('sqlite-internal-detail-that-must-not-leak');
  });
});
