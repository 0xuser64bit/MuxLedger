import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { offsetNeedsLimit, pageFields } from '../../lib/paging.js';
import { parseInput } from '../../lib/validation.js';
import type { ReconciliationService } from './service.js';

const paymentsQuerySchema = offsetNeedsLimit(
  z.object({
    invoiceId: z.uuid().optional(),
    customerId: z.uuid().optional(),
    destinationId: z.uuid().optional(),
    unmatched: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    ...pageFields,
  }),
);

const invoiceListQuerySchema = offsetNeedsLimit(
  z.object({
    customerId: z.uuid().optional(),
    ...pageFields,
  }),
);

export function registerReconciliationRoutes(
  app: FastifyInstance,
  service: ReconciliationService,
): void {
  app.get('/invoices', async (request) => {
    const query = parseInput(invoiceListQuerySchema, request.query ?? {});
    return service.listInvoices(query);
  });

  app.get<{ Params: { id: string } }>('/invoices/:id', async (request) => {
    return service.getInvoice(request.params.id);
  });

  app.get('/payments', async (request) => {
    const query = parseInput(paymentsQuerySchema, request.query ?? {});
    return service.listPayments(query);
  });
}
