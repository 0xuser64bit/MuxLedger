import process from 'node:process';

import { loadLocalEnvFile } from '../config/load-dotenv.js';
import { loadRuntimeConfigOrExit } from '../config/load-runtime-config.js';
import { createLogger } from '../lib/logger.js';
import { createDatabase } from './client.js';
import { DEMO_ASSET_CONTRACT_ID, DEMO_CONTRACT_ID, seedDemoData } from './demo-seed.js';

function main(): void {
  loadLocalEnvFile();
  const config = loadRuntimeConfigOrExit();
  if (!config) {
    return;
  }

  const logger = createLogger(config);

  if (config.NODE_ENV === 'production') {
    logger.error('demo_seed.production_refused: demo data is only for local development');
    process.exitCode = 1;
    return;
  }

  if (
    config.STELLAR_CONTRACT_ID !== DEMO_CONTRACT_ID ||
    config.STELLAR_ASSET_CONTRACT_ID !== DEMO_ASSET_CONTRACT_ID
  ) {
    logger.error(
      'demo_seed.contract_mismatch: the demo fixture replays transfers for the public testnet deployment; restore the default STELLAR_CONTRACT_ID and STELLAR_ASSET_CONTRACT_ID in apps/api/.env',
    );
    process.exitCode = 1;
    return;
  }

  let database;
  try {
    database = createDatabase({ path: config.DATABASE_PATH });
    const summary = seedDemoData(database);
    logger.info(summary, 'demo_seed.completed');
    process.stdout.write(
      '\nDemo workspace ready. Run `pnpm dev`, open http://localhost:3000/login, and sign in with DASHBOARD_PASSWORD from apps/web/.env.local.\n\n',
    );
  } catch (error) {
    logger.error(
      { err: error instanceof Error ? error.message : 'Demo seed failed' },
      'demo_seed.failed',
    );
    process.exitCode = 1;
  } finally {
    database?.close();
  }
}

main();
