import type { FastifyInstance } from 'fastify';

import type { DestinationService } from './service.js';

export function registerDestinationRoutes(app: FastifyInstance, service: DestinationService): void {
  app.post('/destinations', async (request, reply) => {
    const destination = service.create(request.body);
    return reply.status(201).send(destination);
  });

  app.get<{ Params: { id: string } }>('/destinations/:id', async (request) => {
    return service.get(request.params.id);
  });
}
