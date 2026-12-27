import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { offsetNeedsLimit, pageFields } from '../../lib/paging.js';
import { parseInput } from '../../lib/validation.js';
import type { CustomerService } from './service.js';

const customerListQuerySchema = offsetNeedsLimit(z.object(pageFields));

export function registerCustomerRoutes(app: FastifyInstance, service: CustomerService): void {
  app.get('/customers', async (request) => {
    return service.list(parseInput(customerListQuerySchema, request.query ?? {}));
  });

  app.post('/customers', async (request, reply) => {
    const customer = service.create(request.body);
    return reply.status(201).send(customer);
  });

  app.get<{ Params: { id: string } }>('/customers/:id', async (request) => {
    return service.get(request.params.id);
  });
}
