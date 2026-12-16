import type { FastifyInstance } from 'fastify';

import type { CustomerService } from './service.js';

export function registerCustomerRoutes(app: FastifyInstance, service: CustomerService): void {
  app.get('/customers', async () => {
    return service.list();
  });

  app.post('/customers', async (request, reply) => {
    const customer = service.create(request.body);
    return reply.status(201).send(customer);
  });

  app.get<{ Params: { id: string } }>('/customers/:id', async (request) => {
    return service.get(request.params.id);
  });
}
