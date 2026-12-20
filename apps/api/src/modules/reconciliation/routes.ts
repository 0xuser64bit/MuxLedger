import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { parseInput } from '../../lib/validation.js';
import type { ReconciliationService } from './service.js';

const paymentsQuerySchema = z
  .object({
    invoiceId: z.uuid().optional(),
    customerId: z.uuid().optional(),
    destinationId: z.uuid().optional(),
    unmatched: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    limit: z.coerce.number().int().min(1).max(1000).optional(),
    offset: z.coerce.number().int().min(0).max(1_000_000).optional(),
  })
  .refine((query) => query.offset === undefined || query.limit !== undefined, {
    path: ['limit'],
  });

const invoiceListQuerySchema = z.object({
  customerId: z.uuid().optional(),
});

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
