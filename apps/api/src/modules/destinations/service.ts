import { randomUUID } from 'node:crypto';

import { parseUint64, type Uint64String } from '@muxledger/domain';
import { formatMuxedContractAddress } from '@muxledger/stellar';
import { and, asc, eq, type SQL } from 'drizzle-orm';
import { z } from 'zod';

import type { DatabaseClient, DrizzleDatabase } from '../../db/client.js';
import { isUniqueConstraintError } from '../../db/errors.js';
import { chainPayments, customers, destinations, invoices } from '../../db/schema.js';
import { AppError } from '../../lib/errors.js';
import { limitAndOffset, type PageQuery } from '../../lib/paging.js';
import { parseInput, validationError } from '../../lib/validation.js';

const MAX_ALLOCATION_ATTEMPTS = 5;

const createDestinationSchema = z.object({
  customerId: z.uuid().optional(),
  invoiceId: z.uuid().optional(),
});

export interface DestinationRecord {
  readonly id: string;
  readonly address: string;
  readonly contractId: string;
  readonly muxedId: string;
  readonly customerId: string;
  readonly invoiceId: string | null;
  readonly createdAt: string;
}

export interface DestinationServiceDeps {
  readonly database: DatabaseClient;
  readonly contractId: string;
  readonly generateMuxedId: () => Uint64String;
  readonly newId?: () => string;
  readonly now?: () => Date;
}

export interface DestinationListFilters extends PageQuery {
  readonly customerId?: string | undefined;
  readonly invoiceId?: string | undefined;
}

export class DestinationService {
  private readonly db: DrizzleDatabase;
  private readonly contractId: string;
  private readonly generateMuxedId: () => Uint64String;
  private readonly newId: () => string;
  private readonly now: () => Date;

  constructor({
    database,
    contractId,
    generateMuxedId,
    newId = randomUUID,
    now = () => new Date(),
  }: DestinationServiceDeps) {
    this.db = database.db;
    this.contractId = contractId;
    this.generateMuxedId = generateMuxedId;
    this.newId = newId;
    this.now = now;
  }

  create(input: unknown): DestinationRecord {
    const data = parseInput(createDestinationSchema, input);
    if (!data.customerId && !data.invoiceId) {
      throw validationError();
    }

    let customerId: string;
    const invoiceId = data.invoiceId ?? null;

    if (data.invoiceId) {
      const invoice = this.db
        .select({ id: invoices.id, customerId: invoices.customerId })
        .from(invoices)
        .where(eq(invoices.id, data.invoiceId))
        .get();

      if (!invoice) {
        throw new AppError('invoice_not_found', 'Invoice not found', 404);
      }
      if (data.customerId && data.customerId !== invoice.customerId) {
        throw new AppError('customer_invoice_mismatch', 'Customer does not match invoice', 409);
      }
      customerId = invoice.customerId;
    } else {
      customerId = data.customerId as string;
      const customer = this.db
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.id, customerId))
        .get();
      if (!customer) {
        throw new AppError('customer_not_found', 'Customer not found', 404);
      }
    }

    for (let attempt = 0; attempt < MAX_ALLOCATION_ATTEMPTS; attempt += 1) {
      let muxedId: Uint64String;
      try {
        muxedId = parseUint64(this.generateMuxedId());
      } catch {
        throw new AppError(
          'destination_allocation_failed',
          'Could not allocate a unique destination',
          500,
        );
      }

      const existing = this.db
        .select({ id: destinations.id })
        .from(destinations)
        .where(and(eq(destinations.contractId, this.contractId), eq(destinations.muxedId, muxedId)))
        .get();
      if (existing) {
        continue;
      }

      const existingPayment = this.db
        .select({ eventId: chainPayments.eventId })
        .from(chainPayments)
        .where(
          and(eq(chainPayments.contractId, this.contractId), eq(chainPayments.muxedId, muxedId)),
        )
        .get();
      if (existingPayment) {
        continue;
      }

      const record: DestinationRecord = {
        id: this.newId(),
        address: formatMuxedContractAddress(this.contractId, muxedId),
        contractId: this.contractId,
        muxedId,
        customerId,
        invoiceId,
        createdAt: this.now().toISOString(),
      };

      try {
        this.db.insert(destinations).values(record).run();
        return record;
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          continue;
        }
        throw error;
      }
    }

    throw new AppError(
      'destination_allocation_failed',
      'Could not allocate a unique destination',
      500,
    );
  }

  list(filters: DestinationListFilters = {}): DestinationRecord[] {
    const conditions: SQL[] = [];
    if (filters.customerId !== undefined) {
      conditions.push(eq(destinations.customerId, filters.customerId));
    }
    if (filters.invoiceId !== undefined) {
      conditions.push(eq(destinations.invoiceId, filters.invoiceId));
    }

    const { limit, offset } = limitAndOffset(filters);
    return this.db
      .select({
        id: destinations.id,
        address: destinations.address,
        contractId: destinations.contractId,
        muxedId: destinations.muxedId,
        customerId: destinations.customerId,
        invoiceId: destinations.invoiceId,
        createdAt: destinations.createdAt,
      })
      .from(destinations)
      .where(and(...conditions))
      .orderBy(asc(destinations.createdAt), asc(destinations.id))
      .limit(limit)
      .offset(offset)
      .all();
  }

  get(id: unknown): DestinationRecord {
    const destinationId = parseInput(z.uuid(), id);
    const record = this.db
      .select({
        id: destinations.id,
        address: destinations.address,
        contractId: destinations.contractId,
        muxedId: destinations.muxedId,
        customerId: destinations.customerId,
        invoiceId: destinations.invoiceId,
        createdAt: destinations.createdAt,
      })
      .from(destinations)
      .where(eq(destinations.id, destinationId))
      .get();

    if (!record) {
      throw new AppError('destination_not_found', 'Destination not found', 404);
    }

    return record;
  }
}
