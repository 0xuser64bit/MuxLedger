import type { FastifyInstance } from 'fastify';

import type { Env } from '../config/env.js';
import type { DatabaseClient } from '../db/client.js';
import { StatusService } from '../modules/status/service.js';
import { isWorkerHealthy, workerHealth } from '../modules/status/worker-health.js';

export interface HealthResponse {
  status: 'ok';
  service: 'muxledger-api';
}

export interface ReadyResponse {
  status: 'ready';
  checks: {
    database: 'ok';
  };
}

export interface NotReadyResponse {
  status: 'not_ready';
  checks: {
    database: 'error';
  };
}

export interface HealthRoutesOptions {
  config: Env;
  database: DatabaseClient;
  now?: (() => Date) | undefined;
}

export async function registerHealthRoutes(
  app: FastifyInstance,
  { config, database, now = () => new Date() }: HealthRoutesOptions,
): Promise<void> {
  const status = new StatusService({ database, config });

  app.get('/health', async (): Promise<HealthResponse> => {
    return {
      status: 'ok',
      service: 'muxledger-api',
    };
  });

  // For uptime monitors, which cannot send a token: one word and a status code.
  app.get('/health/worker', async (_request, reply) => {
    const health = workerHealth(status.getStatus(), now());
    return reply.status(isWorkerHealthy(health) ? 200 : 503).send({ status: health });
  });

  app.get('/ready', async (request, reply): Promise<ReadyResponse | NotReadyResponse> => {
    try {
      database.ping();
      return {
        status: 'ready',
        checks: { database: 'ok' },
      };
    } catch (error) {
      request.log.error({ err: error }, 'readiness.failed');
      return reply.status(503).send({
        status: 'not_ready',
        checks: { database: 'error' },
      } satisfies NotReadyResponse);
    }
  });
}
