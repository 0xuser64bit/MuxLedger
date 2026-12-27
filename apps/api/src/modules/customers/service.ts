import { randomUUID } from 'node:crypto';

import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';

import type { DatabaseClient, DrizzleDatabase } from '../../db/client.js';
import { isUniqueConstraintError } from '../../db/errors.js';
import { customers } from '../../db/schema.js';
import { AppError } from '../../lib/errors.js';
import { limitAndOffset, type PageQuery } from '../../lib/paging.js';
import { parseInput } from '../../lib/validation.js';

const createCustomerSchema = z.object({
  name: z.string().trim().min(1).max(200),
  externalRef: z.string().trim().min(1).max(200).nullable().optional(),
});

export interface CustomerRecord {
  readonly id: string;
  readonly name: string;
  readonly externalRef: string | null;
  readonly createdAt: string;
}

export interface CustomerServiceDeps {
  readonly database: DatabaseClient;
  readonly newId?: () => string;
  readonly now?: () => Date;
}

export class CustomerService {
  private readonly db: DrizzleDatabase;
  private readonly newId: () => string;
  private readonly now: () => Date;

  constructor({ database, newId = randomUUID, now = () => new Date() }: CustomerServiceDeps) {
    this.db = database.db;
    this.newId = newId;
    this.now = now;
  }

  create(input: unknown): CustomerRecord {
    const data = parseInput(createCustomerSchema, input);
    const record: CustomerRecord = {
      id: this.newId(),
      name: data.name,
      externalRef: data.externalRef ?? null,
      createdAt: this.now().toISOString(),
    };

    try {
      this.db.insert(customers).values(record).run();
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppError('customer_exists', 'Customer external reference already exists', 409);
      }
      throw error;
    }

    return record;
  }

  list(query: PageQuery = {}): CustomerRecord[] {
    const { limit, offset } = limitAndOffset(query);
    return this.db
      .select({
        id: customers.id,
        name: customers.name,
        externalRef: customers.externalRef,
        createdAt: customers.createdAt,
      })
      .from(customers)
      .orderBy(asc(customers.createdAt), asc(customers.id))
      .limit(limit)
      .offset(offset)
      .all();
  }

  get(id: unknown): CustomerRecord {
    const customerId = parseInput(z.uuid(), id);
    const record = this.db
      .select({
        id: customers.id,
        name: customers.name,
        externalRef: customers.externalRef,
        createdAt: customers.createdAt,
      })
      .from(customers)
      .where(eq(customers.id, customerId))
      .get();

    if (!record) {
      throw new AppError('customer_not_found', 'Customer not found', 404);
    }

    return record;
  }
}
