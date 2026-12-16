import { afterEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import { createLogger } from '../src/lib/logger.js';

const testConfig = { NODE_ENV: 'test' as const, LOG_LEVEL: 'silent' as const };

function silentLogger() {
  return createLogger(testConfig, {
    write(): void {
      /* test sink: discard logs */
    },
  });
}

const apps: ReturnType<typeof buildApp>[] = [];

function makeApp() {
  const app = buildApp({ config: testConfig, logger: silentLogger() });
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
