import { randomUUID } from 'node:crypto';

import { and, asc, count, desc, eq, lte, sql } from 'drizzle-orm';

import type { DatabaseClient, DrizzleDatabase } from '../../db/client.js';
import { webhookDeliveries } from '../../db/schema.js';
import type { Logger } from '../../lib/logger.js';
import { AppError } from '../../lib/errors.js';
import { signWebhook } from './signature.js';

export type WebhookEventType =
  'payment.received' | 'invoice.paid' | 'payment.refunded' | 'treasury.changed';

type Transaction = Parameters<Parameters<DrizzleDatabase['transaction']>[0]>[0];

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/** Waits between attempts. A delivery fails for good after the last one. */
export const RETRY_DELAYS_MS = [
  5 * SECOND,
  30 * SECOND,
  2 * MINUTE,
  15 * MINUTE,
  HOUR,
  6 * HOUR,
  24 * HOUR,
];

/** Events of one payment share a timestamp; the row number keeps their order. */
const rowNumber = sql`${webhookDeliveries}.rowid`;

const REQUEST_TIMEOUT_MS = 10_000;
const BATCH_SIZE = 20;

/**
 * Queues an event inside the caller's transaction, so the event exists if and
 * only if the ledger change it describes was committed.
 */
export function enqueueWebhook(
  tx: Transaction,
  type: WebhookEventType,
  data: Readonly<Record<string, unknown>>,
  now: string,
): void {
  tx.insert(webhookDeliveries)
    .values({
      id: `msg_${randomUUID()}`,
      eventType: type,
      payload: JSON.stringify({ type, timestamp: now, data }),
      status: 'pending',
      attempts: 0,
      nextAttemptAt: now,
      createdAt: now,
    })
    .run();
}

export interface WebhookDispatcherDeps {
  readonly database: DatabaseClient;
  readonly logger: Logger;
  readonly url: string;
  readonly secret: string;
  readonly now?: () => Date;
  readonly fetch?: typeof globalThis.fetch;
}

/** Delivers queued events at least once. Receivers deduplicate by `webhook-id`. */
export class WebhookDispatcher {
  private readonly db: DrizzleDatabase;
  private readonly logger: Logger;
  private readonly url: string;
  private readonly secret: string;
  private readonly now: () => Date;
  private readonly fetch: typeof globalThis.fetch;

  constructor({
    database,
    logger,
    url,
    secret,
    now = () => new Date(),
    fetch = globalThis.fetch,
  }: WebhookDispatcherDeps) {
    this.db = database.db;
    this.logger = logger;
    this.url = url;
    this.secret = secret;
    this.now = now;
    this.fetch = fetch;
  }

  async deliverDue(signal?: AbortSignal): Promise<void> {
    const due = this.db
      .select()
      .from(webhookDeliveries)
      .where(
        and(
          eq(webhookDeliveries.status, 'pending'),
          lte(webhookDeliveries.nextAttemptAt, this.now().toISOString()),
        ),
      )
      .orderBy(asc(webhookDeliveries.createdAt), asc(rowNumber))
      .limit(BATCH_SIZE)
      .all();

    for (const delivery of due) {
      if (signal?.aborted) {
        return;
      }
      const response = await this.send(delivery.id, delivery.payload, signal);
      if (signal?.aborted) {
        return;
      }

      const delivered = /^2\d\d$/.test(response);
      const attempts = delivery.attempts + 1;
      const retryDelay = RETRY_DELAYS_MS[delivery.attempts];
      const at = this.now();
      this.db
        .update(webhookDeliveries)
        .set({
          attempts,
          lastResponse: response,
          status: delivered ? 'delivered' : retryDelay === undefined ? 'failed' : 'pending',
          deliveredAt: delivered ? at.toISOString() : null,
          nextAttemptAt: new Date(at.getTime() + (retryDelay ?? 0)).toISOString(),
        })
        .where(eq(webhookDeliveries.id, delivery.id))
        .run();
      this.logger.info(
        { deliveryId: delivery.id, type: delivery.eventType, attempts, response },
        delivered ? 'webhook.delivered' : 'webhook.attempt_failed',
      );
    }
  }

  /** Returns the HTTP status, or a short reason when there was no response. */
  private async send(id: string, body: string, signal?: AbortSignal): Promise<string> {
    const timestamp = Math.floor(this.now().getTime() / 1000);
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    try {
      const response = await this.fetch(this.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'webhook-id': id,
          'webhook-timestamp': String(timestamp),
          'webhook-signature': signWebhook(this.secret, { id, timestamp, body }),
        },
        body,
        // A redirect could forward a signed payload to another host.
        redirect: 'manual',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      // Only the status counts, so a connection that breaks now changes nothing.
      await response.body?.cancel().catch(() => undefined);
      return String(response.status);
    } catch {
      return timeout.aborted ? 'timeout' : 'network_error';
    }
  }
}

export const WEBHOOK_DELIVERY_STATUSES = ['pending', 'delivered', 'failed'] as const;
export type WebhookDeliveryStatus = (typeof WEBHOOK_DELIVERY_STATUSES)[number];

export interface WebhookDeliveryRecord {
  readonly id: string;
  readonly eventType: string;
  readonly status: WebhookDeliveryStatus;
  readonly attempts: number;
  readonly lastResponse: string | null;
  readonly createdAt: string;
  readonly deliveredAt: string | null;
}

const DELIVERY_COLUMNS = {
  id: webhookDeliveries.id,
  eventType: webhookDeliveries.eventType,
  status: webhookDeliveries.status,
  attempts: webhookDeliveries.attempts,
  lastResponse: webhookDeliveries.lastResponse,
  createdAt: webhookDeliveries.createdAt,
  deliveredAt: webhookDeliveries.deliveredAt,
};

export interface WebhookDeliveryQuery {
  readonly status?: WebhookDeliveryStatus | undefined;
  readonly limit?: number | undefined;
}

/** The newest deliveries first. */
export function listWebhookDeliveries(
  database: DatabaseClient,
  { status, limit = 20 }: WebhookDeliveryQuery = {},
): WebhookDeliveryRecord[] {
  return database.db
    .select(DELIVERY_COLUMNS)
    .from(webhookDeliveries)
    .where(status === undefined ? undefined : eq(webhookDeliveries.status, status))
    .orderBy(desc(webhookDeliveries.createdAt), desc(rowNumber))
    .limit(limit)
    .all();
}

export function countWebhookDeliveries(
  database: DatabaseClient,
): Record<WebhookDeliveryStatus, number> {
  const counts = { pending: 0, delivered: 0, failed: 0 };
  for (const row of database.db
    .select({ status: webhookDeliveries.status, count: count() })
    .from(webhookDeliveries)
    .groupBy(webhookDeliveries.status)
    .all()) {
    counts[row.status] = row.count;
  }
  return counts;
}

/**
 * Queues a delivery that failed for good again, with a full set of attempts.
 * The ID stays the same, so a receiver that did process it can tell.
 */
export function retryWebhookDelivery(
  database: DatabaseClient,
  id: string,
  now: Date,
): WebhookDeliveryRecord {
  return database.db.transaction(
    (tx) => {
      const record = tx
        .update(webhookDeliveries)
        .set({ status: 'pending', attempts: 0, nextAttemptAt: now.toISOString() })
        .where(and(eq(webhookDeliveries.id, id), eq(webhookDeliveries.status, 'failed')))
        .returning(DELIVERY_COLUMNS)
        .get();
      if (record) {
        return record;
      }
      const exists = tx
        .select({ id: webhookDeliveries.id })
        .from(webhookDeliveries)
        .where(eq(webhookDeliveries.id, id))
        .get();
      throw exists
        ? new AppError('webhook_not_failed', 'Only a failed delivery can be sent again', 409)
        : new AppError('webhook_not_found', 'Webhook delivery not found', 404);
    },
    { behavior: 'immediate' },
  );
}
