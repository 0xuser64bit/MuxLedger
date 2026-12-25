import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import type { DatabaseClient } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import { parseInput } from '../../lib/validation.js';
import {
  WEBHOOK_DELIVERY_STATUSES,
  countWebhookDeliveries,
  listWebhookDeliveries,
  retryWebhookDelivery,
} from './service.js';

const listQuerySchema = z.object({
  status: z.enum(WEBHOOK_DELIVERY_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export interface WebhookRoutesDeps {
  readonly database: DatabaseClient;
  readonly enabled: boolean;
  readonly now: () => Date;
}

export function registerWebhookRoutes(
  app: FastifyInstance,
  { database, enabled, now }: WebhookRoutesDeps,
): void {
  app.get('/webhooks/deliveries', async (request) => {
    const query = parseInput(listQuerySchema, request.query ?? {});
    return {
      enabled,
      counts: countWebhookDeliveries(database),
      items: listWebhookDeliveries(database, query),
    };
  });

  app.post<{ Params: { id: string } }>('/webhooks/deliveries/:id/retry', async (request) => {
    if (!enabled) {
      // Nothing would ever send it.
      throw new AppError('webhooks_disabled', 'Webhooks are not configured', 409);
    }
    return retryWebhookDelivery(database, request.params.id, now());
  });
}
