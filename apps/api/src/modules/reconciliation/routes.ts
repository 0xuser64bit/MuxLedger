import type { FastifyInstance } from 'fastify';

import type { ReconciliationService } from './service.js';

export function registerReconciliationRoutes(
  app: FastifyInstance,
  service: ReconciliationService,
): void {
  app.get('/invoices', async () => {
    return service.listInvoices();
  });

  app.get<{ Params: { id: string } }>('/invoices/:id', async (request) => {
    return service.getInvoice(request.params.id);
  });

  app.get('/payments', async () => {
    return service.listPayments();
  });
}
