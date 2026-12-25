import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';

import { createDatabase } from '../apps/api/src/db/client';
import { webhookDeliveries } from '../apps/api/src/db/schema';
import { E2E_DB_PATH, E2E_ENV, E2E_FAILED_DELIVERY, E2E_ROOT } from './env';

function run(script: string): void {
  const result = spawnSync('pnpm', ['exec', 'tsx', script], {
    cwd: E2E_ROOT,
    env: {
      ...process.env,
      ...E2E_ENV,
      DATABASE_PATH: E2E_DB_PATH,
    },
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(
      `E2E preparation failed for ${script}:\n${result.stdout ?? ''}\n${result.stderr ?? ''}`,
    );
  }
}

for (const suffix of ['', '-shm', '-wal']) {
  rmSync(`${E2E_DB_PATH}${suffix}`, { force: true });
}
mkdirSync(path.dirname(E2E_DB_PATH), { recursive: true });

run('apps/api/src/db/migrate-cli.ts');
run('apps/api/src/db/demo-seed-cli.ts');

const database = createDatabase({ path: E2E_DB_PATH });
const failedAt = '2026-12-23T07:27:40.000Z';
database.db
  .insert(webhookDeliveries)
  .values({
    id: E2E_FAILED_DELIVERY,
    eventType: 'invoice.paid',
    payload: JSON.stringify({ type: 'invoice.paid', timestamp: failedAt, data: {} }),
    status: 'failed',
    attempts: 8,
    nextAttemptAt: failedAt,
    lastResponse: '500',
    createdAt: failedAt,
  })
  .run();
database.close();

process.stdout.write(`E2E database ready at ${E2E_DB_PATH}\n`);
