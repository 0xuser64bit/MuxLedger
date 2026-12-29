import { randomBytes, randomUUID } from 'node:crypto';

import { parseUint64, type Uint64String } from '@muxledger/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { acceptedAssets, type Env } from '../config/env.js';
import type { DatabaseClient } from '../db/client.js';
import { parseInput } from '../lib/validation.js';
import { registerBearerAuth } from '../modules/auth/bearer.js';
import { BooksService } from '../modules/books/service.js';
import { CheckoutService } from '../modules/checkout/service.js';
import { registerCustomerRoutes } from '../modules/customers/routes.js';
import { CustomerService } from '../modules/customers/service.js';
import { registerDestinationRoutes } from '../modules/destinations/routes.js';
import { DestinationService } from '../modules/destinations/service.js';
import { registerInvoiceRoutes } from '../modules/invoices/routes.js';
import { InvoiceService } from '../modules/invoices/service.js';
import { registerOperatorViewRoutes } from '../modules/operator/routes.js';
import { OperatorViewService } from '../modules/operator/service.js';
import { registerReconciliationRoutes } from '../modules/reconciliation/routes.js';
import { ReconciliationService } from '../modules/reconciliation/service.js';
import { registerStatusRoutes } from '../modules/status/routes.js';
import { StatusService } from '../modules/status/service.js';
import { registerWebhookRoutes } from '../modules/webhooks/routes.js';

export interface ProductRuntime {
  readonly newId?: () => string;
  readonly now?: () => Date;
  readonly generateMuxedId?: () => Uint64String;
}

export interface V1RoutesOptions {
  readonly config: Env;
  readonly database: DatabaseClient;
  readonly runtime?: ProductRuntime | undefined;
}

const booksQuerySchema = z.object({ assetContractId: z.string().optional() });

function defaultMuxedIdGenerator(): Uint64String {
  const value = randomBytes(8).readBigUInt64BE().toString();
  return parseUint64(value);
}

export async function registerV1Routes(
  app: FastifyInstance,
  { config, database, runtime = {} }: V1RoutesOptions,
): Promise<void> {
  const newId = runtime.newId ?? randomUUID;
  const now = runtime.now ?? (() => new Date());
  const generateMuxedId = runtime.generateMuxedId ?? defaultMuxedIdGenerator;

  const customerService = new CustomerService({ database, newId, now });
  const invoiceService = new InvoiceService({
    database,
    assets: acceptedAssets(config),
    newId,
    now,
  });
  const destinationService = new DestinationService({
    database,
    contractId: config.STELLAR_CONTRACT_ID,
    newId,
    now,
    generateMuxedId,
  });
  const reconciliationService = new ReconciliationService({ database });
  const operatorViewService = new OperatorViewService({
    database,
    mainAssetContractId: config.STELLAR_ASSET_CONTRACT_ID,
  });
  const booksService = new BooksService({ database, config });
  const checkoutService = new CheckoutService({ database, reconciliation: reconciliationService });
  const statusService = new StatusService({ database, config });

  await app.register(
    async (scoped) => {
      registerBearerAuth(scoped, config.API_ACCESS_TOKEN);
      registerCustomerRoutes(scoped, customerService);
      registerInvoiceRoutes(scoped, database, invoiceService, destinationService);
      registerDestinationRoutes(scoped, destinationService);
      registerReconciliationRoutes(scoped, reconciliationService);
      registerOperatorViewRoutes(scoped, operatorViewService);
      registerStatusRoutes(scoped, {
        database,
        status: statusService,
        books: booksService,
        now,
      });
      registerWebhookRoutes(scoped, {
        database,
        enabled: config.WEBHOOK_URL !== undefined,
        now,
      });
      scoped.get('/books', async (request) => {
        const { assetContractId } = parseInput(booksQuerySchema, request.query ?? {});
        return booksService.getBooks(assetContractId);
      });
      scoped.get<{ Params: { id: string } }>('/checkout/:id', async (request) =>
        checkoutService.get(request.params.id),
      );
    },
    { prefix: '/v1' },
  );
}
