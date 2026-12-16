import process from 'node:process';

import { buildApp } from './app.js';
import { EnvValidationError, loadEnv, type Env } from './config/env.js';
import { loadLocalEnvFile } from './config/load-dotenv.js';
import { createLogger, type Logger } from './lib/logger.js';

function installShutdownHandlers(logger: Logger, app: ReturnType<typeof buildApp>): void {
  let shuttingDown = false;

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info({ signal }, 'server.stopping');

    try {
      await app.close();
      logger.info('server.stopped');
    } catch (error) {
      logger.error({ err: error }, 'server.shutdown_failed');
      process.exitCode = 1;
    }
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

function loadConfigOrExit(): Env | null {
  try {
    return loadEnv(process.env);
  } catch (error) {
    const message =
      error instanceof EnvValidationError ? error.message : 'Environment validation failed.';
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
    return null;
  }
}

async function main(): Promise<void> {
  loadLocalEnvFile();
  const config = loadConfigOrExit();

  if (!config) {
    return;
  }

  const logger = createLogger(config);
  const app = buildApp({ config, logger });
  installShutdownHandlers(logger, app);

  try {
    const address = await app.listen({ host: config.HOST, port: config.PORT });
    logger.info({ address, host: config.HOST, port: config.PORT }, 'server.started');
  } catch (error) {
    logger.fatal({ err: error }, 'server.start_failed');
    process.exitCode = 1;
    await app.close().catch(() => undefined);
  }
}

void main();
