import { and, eq, isNotNull, sql, type SQL } from 'drizzle-orm';

import type { DrizzleDatabase } from '../../db/client.js';
import { chainPayments, destinations, refunds } from '../../db/schema.js';

type Reader = Pick<DrizzleDatabase, 'select'>;

/** A refund larger than its payment cannot push a total below zero. */
export function atLeastZero(amount: bigint): bigint {
  return amount > 0n ? amount : 0n;
}

/**
 * A contract refunds only what it received, so the reference alone is not enough.
 * It does not check the asset either, and a refund sent in another one cannot be
 * subtracted: units of two assets have nothing to do with each other.
 */
export const isRefundOfPayment = and(
  eq(refunds.paymentRef, chainPayments.paymentRef),
  eq(refunds.contractId, chainPayments.contractId),
  eq(refunds.assetContractId, chainPayments.assetContractId),
);

/** Verified payments minus their refunds, per invoice. */
export function netReceivedByInvoice(
  db: Reader,
  only: { readonly invoiceId?: string; readonly customerId?: string | undefined } = {},
): Map<string, string> {
  const column = destinations.invoiceId;
  const condition: SQL | undefined = and(
    isNotNull(column),
    only.invoiceId === undefined ? undefined : eq(column, only.invoiceId),
    only.customerId === undefined ? undefined : eq(destinations.customerId, only.customerId),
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
    .innerJoin(chainPayments, isRefundOfPayment)
    .innerJoin(destinations, eq(chainPayments.destinationId, destinations.id))
    .where(condition)
    .groupBy(column)
    .all();

  const refundedById = new Map(refunded.map((row) => [row.id, BigInt(row.total)]));
  const net = new Map<string, string>();
  for (const row of paid) {
    if (row.id !== null) {
      const total = BigInt(row.total) - (refundedById.get(row.id) ?? 0n);
      net.set(row.id, atLeastZero(total).toString());
    }
  }
  return net;
}
