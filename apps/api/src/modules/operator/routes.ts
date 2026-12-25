import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { parseInput } from '../../lib/validation.js';
import {
  DEFAULT_PAGE_LIMIT,
  MAX_EXPORT_ROWS,
  MAX_PAGE_LIMIT,
  type OperatorViewService,
} from './service.js';

const searchQuery = z.preprocess((value) => {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}, z.string().max(100).optional());

const pageQuerySchema = z.object({
  q: searchQuery,
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).default(DEFAULT_PAGE_LIMIT),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

const customerId = z.uuid().optional();

const destinationQuerySchema = pageQuerySchema.extend({ customerId });

const invoiceQuerySchema = pageQuerySchema.extend({
  customerId,
  status: z.enum(['unpaid', 'partial', 'paid', 'overpaid']).optional(),
});

const paymentQuerySchema = pageQuerySchema.extend({
  customerId,
  attribution: z.enum(['invoice', 'customer', 'unmatched']).optional(),
});

/** The same filters as the list on screen, without its pages. */
const paging = { limit: true, offset: true } as const;
const invoiceExportSchema = invoiceQuerySchema.omit(paging);
const paymentExportSchema = paymentQuerySchema.omit(paging);

export function registerOperatorViewRoutes(
  app: FastifyInstance,
  service: OperatorViewService,
): void {
  app.get('/operator/overview', async () => {
    return service.getOverview();
  });

  app.get('/operator/customers', async (request) => {
    const query = parseInput(pageQuerySchema, request.query ?? {});
    return service.listCustomers(query);
  });

  app.get('/operator/customers/:id', async (request) => {
    const { id } = parseInput(z.object({ id: z.uuid() }), request.params);
    return service.getCustomer(id);
  });

  app.get('/operator/invoices', async (request) => {
    const query = parseInput(invoiceQuerySchema, request.query ?? {});
    return service.listInvoices(query);
  });

  app.get('/operator/invoices/export', async (request) => {
    const query = parseInput(invoiceExportSchema, request.query ?? {});
    return service.listInvoices({ ...query, limit: MAX_EXPORT_ROWS });
  });

  app.get('/operator/destinations', async (request) => {
    const query = parseInput(destinationQuerySchema, request.query ?? {});
    return service.listDestinations(query);
  });

  app.get('/operator/payments', async (request) => {
    const query = parseInput(paymentQuerySchema, request.query ?? {});
    return service.listPayments(query);
  });

  app.get('/operator/payments/export', async (request) => {
    const query = parseInput(paymentExportSchema, request.query ?? {});
    return service.listPayments({ ...query, limit: MAX_EXPORT_ROWS });
  });
}
