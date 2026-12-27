import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { offsetNeedsLimit, pageFields } from '../../lib/paging.js';
import { parseInput } from '../../lib/validation.js';
import type { DestinationService } from './service.js';

const destinationListQuerySchema = offsetNeedsLimit(
  z.object({
    customerId: z.uuid().optional(),
    invoiceId: z.uuid().optional(),
    ...pageFields,
  }),
);

export function registerDestinationRoutes(app: FastifyInstance, service: DestinationService): void {
  app.get('/destinations', async (request) => {
    const query = parseInput(destinationListQuerySchema, request.query);
    return service.list(query);
  });

  app.post('/destinations', async (request, reply) => {
    const destination = service.create(request.body);
    return reply.status(201).send(destination);
  });

  app.get<{ Params: { id: string } }>('/destinations/:id', async (request) => {
    return service.get(request.params.id);
  });
}
