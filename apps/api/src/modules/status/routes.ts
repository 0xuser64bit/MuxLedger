import type { FastifyInstance } from 'fastify';

import type { DatabaseClient } from '../../db/client.js';
import type { BooksService } from '../books/service.js';
import { countWebhookDeliveries } from '../webhooks/service.js';
import { METRICS_CONTENT_TYPE, renderMetrics } from './metrics.js';
import type { StatusService } from './service.js';

export interface StatusRoutesDeps {
  readonly database: DatabaseClient;
  readonly status: StatusService;
  readonly books: BooksService;
  readonly now: () => Date;
}

export function registerStatusRoutes(
  app: FastifyInstance,
  { database, status, books, now }: StatusRoutesDeps,
): void {
  app.get('/status', async () => {
    return status.getStatus();
  });

  app.get('/metrics', async (_request, reply) =>
    reply.type(METRICS_CONTENT_TYPE).send(
      renderMetrics({
        status: status.getStatus(),
        books: books.getAllBooks(),
        webhooks: countWebhookDeliveries(database),
        now: now(),
      }),
    ),
  );
}
