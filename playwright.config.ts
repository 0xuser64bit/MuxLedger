import { defineConfig } from '@playwright/test';

import { E2E_API_PORT, E2E_DB_PATH, E2E_ENV, E2E_OPERATOR_PASSWORD, E2E_WEB_PORT } from './e2e/env';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${E2E_WEB_PORT}`,
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'pnpm exec tsx apps/api/src/server.ts',
      url: `http://127.0.0.1:${E2E_API_PORT}/ready`,
      timeout: 60_000,
      reuseExistingServer: false,
      env: {
        ...E2E_ENV,
        DATABASE_PATH: E2E_DB_PATH,
        HOST: '127.0.0.1',
        PORT: String(E2E_API_PORT),
      },
    },
    {
      command: `pnpm --filter @muxledger/web dev`,
      url: `http://localhost:${E2E_WEB_PORT}/login`,
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        ...E2E_ENV,
        PORT: String(E2E_WEB_PORT),
      },
    },
  ],
});

export { E2E_OPERATOR_PASSWORD };
