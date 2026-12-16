import type { FastifyInstance } from 'fastify';

import type { DatabaseHealth } from '../db/client.js';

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
  database: DatabaseHealth;
}

export async function registerHealthRoutes(
  app: FastifyInstance,
  { database }: HealthRoutesOptions,
): Promise<void> {
  app.get('/health', async (): Promise<HealthResponse> => {
    return {
      status: 'ok',
      service: 'muxledger-api',
    };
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
