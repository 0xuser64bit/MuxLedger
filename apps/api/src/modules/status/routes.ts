import type { FastifyInstance } from 'fastify';

import type { StatusService } from './service.js';

export function registerStatusRoutes(app: FastifyInstance, service: StatusService): void {
  app.get('/status', async () => {
    return service.getStatus();
  });
}
