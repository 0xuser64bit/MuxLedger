import { createHash } from 'node:crypto';

import { parsePositiveI128, type I128Amount } from '@muxledger/domain';
import { scValToNative } from '@stellar/stellar-sdk';

import { SacEventError, type StellarContractEvent } from './sac-events.js';

export interface TreasuryRefund {
  readonly eventId: string;
  readonly ledger: number;
  readonly ledgerClosedAt: string;
  readonly txHash: string;
  readonly contractId: string;
  readonly assetContractId: string;
  readonly paymentRef: string;
  readonly toAddress: string;
  readonly amountMinor: I128Amount;
}

/** The 32-byte value that identifies a payment in `treasury.refund`. */
export function paymentRef(eventId: string): string {
  return createHash('sha256').update(eventId, 'utf8').digest('hex');
}

/**
 * Decodes a `refunded` event from the configured treasury. Returns `null` for
 * any other event. Only the treasury can emit events under its own ID, so a
 * malformed one means the wrong contract is configured and ingestion stops.
 */
export function parseTreasuryRefundEvent(
  event: StellarContractEvent,
  expected: { readonly contractId: string; readonly assetContractId: string },
): TreasuryRefund | null {
  if (
    event.type !== 'contract' ||
    event.contractId !== expected.contractId ||
    event.inSuccessfulContractCall === false
  ) {
    return null;
  }

  let topics: unknown[];
  let data: unknown;
  try {
    topics = event.topics.map((topic) => scValToNative(topic) as unknown);
    data = scValToNative(event.value);
  } catch {
    throw new SacEventError('Malformed treasury event');
  }

  const [name, asset, reference] = topics;
  if (name !== 'refunded' || asset !== expected.assetContractId) {
    return null;
  }

  const { to, amount } = (data ?? {}) as { to?: unknown; amount?: unknown };
  if (
    !(reference instanceof Uint8Array) ||
    reference.length !== 32 ||
    typeof to !== 'string' ||
    typeof amount !== 'bigint'
  ) {
    throw new SacEventError('Malformed treasury refund event');
  }

  return {
    eventId: event.id,
    ledger: event.ledger,
    ledgerClosedAt: event.ledgerClosedAt,
    txHash: event.txHash,
    contractId: expected.contractId,
    assetContractId: expected.assetContractId,
    paymentRef: Buffer.from(reference).toString('hex'),
    toAddress: to,
    amountMinor: parsePositiveI128(amount.toString()),
  };
}
