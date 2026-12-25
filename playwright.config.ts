import { defineConfig, devices } from '@playwright/test';

import { E2E_API_PORT, E2E_DB_PATH, E2E_ENV, E2E_WEB_PORT } from './e2e/env';

/** Runs against the production builds, so `pnpm build` has to come first. */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${E2E_WEB_PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    // Safari refuses the Secure session cookie over plain HTTP, even on localhost,
    // so it covers what the public sees: the landing page and the checkout.
    { name: 'webkit', use: devices['Desktop Safari'], grep: /@public/ },
  ],
  webServer: [
    {
      command: 'node apps/api/dist/server.js',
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
      command: 'pnpm --filter @muxledger/web start',
      url: `http://localhost:${E2E_WEB_PORT}/login`,
      timeout: 60_000,
      reuseExistingServer: false,
      env: { ...E2E_ENV, NODE_ENV: 'production' },
    },
  ],
});
