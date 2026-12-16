import type { FastifyInstance } from 'fastify';

import type { InvoiceService } from './service.js';

export function registerInvoiceRoutes(app: FastifyInstance, service: InvoiceService): void {
  app.post('/invoices', async (request, reply) => {
    const invoice = service.create(request.body);
    return reply.status(201).send(invoice);
  });

  app.get<{ Params: { id: string } }>('/invoices/:id', async (request) => {
    return service.get(request.params.id);
  });
}
