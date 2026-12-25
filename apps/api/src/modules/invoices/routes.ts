import type { FastifyInstance } from 'fastify';

import { z } from 'zod';

import type { DatabaseClient } from '../../db/client.js';
import { parseInput } from '../../lib/validation.js';
import type { DestinationService } from '../destinations/service.js';
import type { InvoiceService } from './service.js';

const issueAddressSchema = z.object({ issueAddress: z.boolean().default(false) });

export function registerInvoiceRoutes(
  app: FastifyInstance,
  database: DatabaseClient,
  service: InvoiceService,
  destinations: DestinationService,
): void {
  app.post('/invoices', async (request, reply) => {
    const { issueAddress } = parseInput(issueAddressSchema, request.body);
    if (!issueAddress) {
      return reply.status(201).send(service.create(request.body));
    }
    // Both or neither: an invoice without an address cannot be paid.
    const created = database.db.transaction(
      () => {
        const invoice = service.create(request.body);
        return { ...invoice, destination: destinations.create({ invoiceId: invoice.id }) };
      },
      { behavior: 'immediate' },
    );
    return reply.status(201).send(created);
  });
}
