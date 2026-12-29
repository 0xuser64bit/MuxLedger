import { randomUUID } from 'node:crypto';

import { parsePositiveI128 } from '@muxledger/domain';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import type { DatabaseClient, DrizzleDatabase } from '../../db/client.js';
import { isUniqueConstraintError } from '../../db/errors.js';
import { customers, invoices } from '../../db/schema.js';
import { AppError, assetNotAccepted } from '../../lib/errors.js';
import { parseInput, validationError } from '../../lib/validation.js';

const createInvoiceSchema = z.object({
  customerId: z.uuid(),
  reference: z.string().trim().min(1).max(100),
  amountMinor: z.string(),
  assetContractId: z.string().optional(),
});

export interface InvoiceRecord {
  readonly id: string;
  readonly customerId: string;
  readonly reference: string;
  readonly assetContractId: string;
  readonly amountMinor: string;
  readonly createdAt: string;
}

export interface InvoiceServiceDeps {
  readonly database: DatabaseClient;
  /** What invoices can be billed in. The first is used when none is named. */
  readonly assets: readonly [main: string, ...more: string[]];
  readonly newId?: () => string;
  readonly now?: () => Date;
}

export class InvoiceService {
  private readonly db: DrizzleDatabase;
  private readonly assets: InvoiceServiceDeps['assets'];
  private readonly newId: () => string;
  private readonly now: () => Date;

  constructor({
    database,
    assets,
    newId = randomUUID,
    now = () => new Date(),
  }: InvoiceServiceDeps) {
    this.db = database.db;
    this.assets = assets;
    this.newId = newId;
    this.now = now;
  }

  create(input: unknown): InvoiceRecord {
    const data = parseInput(createInvoiceSchema, input);

    let amountMinor: string;
    try {
      amountMinor = parsePositiveI128(data.amountMinor);
    } catch {
      throw validationError();
    }

    // Nobody reads the chain for any other asset, so its payments would never show.
    const assetContractId = data.assetContractId ?? this.assets[0];
    if (!this.assets.includes(assetContractId)) {
      throw assetNotAccepted();
    }

    const customer = this.db
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.id, data.customerId))
      .get();
    if (!customer) {
      throw new AppError('customer_not_found', 'Customer not found', 404);
    }

    const record: InvoiceRecord = {
      id: this.newId(),
      customerId: data.customerId,
      reference: data.reference,
      assetContractId,
      amountMinor,
      createdAt: this.now().toISOString(),
    };

    try {
      this.db.insert(invoices).values(record).run();
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppError('invoice_exists', 'Invoice reference already exists', 409);
      }
      throw error;
    }

    return record;
  }
}
