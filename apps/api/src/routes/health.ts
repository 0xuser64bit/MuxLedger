import type { FastifyInstance } from 'fastify';

export interface HealthResponse {
  status: 'ok';
  service: 'muxledger-api';
}

export async function registerHealthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async (): Promise<HealthResponse> => {
    return {
      status: 'ok',
      service: 'muxledger-api',
    };
  });
}
