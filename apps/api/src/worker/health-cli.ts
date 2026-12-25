import process from 'node:process';

import { loadRuntimeConfigOrExit } from '../config/load-runtime-config.js';
import { createDatabase } from '../db/client.js';
import { StatusService } from '../modules/status/service.js';
import { isWorkerHealthy, workerHealth } from '../modules/status/worker-health.js';

/** Exits 0 while the worker makes progress. The worker's container runs it as its healthcheck. */
function main(): void {
  const config = loadRuntimeConfigOrExit();
  if (!config) {
    return;
  }
  const database = createDatabase({ path: config.DATABASE_PATH });
  try {
    const health = workerHealth(new StatusService({ database, config }).getStatus(), new Date());
    process.stdout.write(`${health}\n`);
    process.exitCode = isWorkerHealthy(health) ? 0 : 1;
  } finally {
    database.close();
  }
}

main();
