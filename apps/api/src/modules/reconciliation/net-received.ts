import { and, eq, isNotNull, sql, type SQL } from 'drizzle-orm';

import type { DrizzleDatabase } from '../../db/client.js';
import { chainPayments, destinations, refunds } from '../../db/schema.js';

type Reader = Pick<DrizzleDatabase, 'select'>;

/**
 * Verified payments minus their refunds, grouped by invoice or by customer. A
 * refund larger than its payment cannot push a total below zero.
 */
export function netReceivedBy(
  db: Reader,
  key: 'invoiceId' | 'customerId',
  onlyId?: string,
): Map<string, string> {
  const column = destinations[key];
  const condition: SQL | undefined = and(
    isNotNull(column),
    onlyId === undefined ? undefined : eq(column, onlyId),
  );

  const paid = db
    .select({
      id: column,
      total: sql<string>`muxledger_sum_amounts(${chainPayments.amountMinor})`,
    })
    .from(chainPayments)
    .innerJoin(destinations, eq(chainPayments.destinationId, destinations.id))
    .where(condition)
    .groupBy(column)
    .all();
  const refunded = db
    .select({ id: column, total: sql<string>`muxledger_sum_amounts(${refunds.amountMinor})` })
    .from(refunds)
    .innerJoin(chainPayments, eq(refunds.paymentRef, chainPayments.paymentRef))
    .innerJoin(destinations, eq(chainPayments.destinationId, destinations.id))
    .where(condition)
    .groupBy(column)
    .all();

  const refundedById = new Map(refunded.map((row) => [row.id, BigInt(row.total)]));
  const net = new Map<string, string>();
  for (const row of paid) {
    if (row.id !== null) {
      const total = BigInt(row.total) - (refundedById.get(row.id) ?? 0n);
      net.set(row.id, (total > 0n ? total : 0n).toString());
    }
  }
  return net;
}
