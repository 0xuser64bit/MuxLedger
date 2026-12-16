import {
  parsePositiveI128,
  parseUint64,
  type I128Amount,
  type Uint64String,
} from '@muxledger/domain';
import { Address, scValToNative } from '@stellar/stellar-sdk';
import type { ScVal } from '@stellar/stellar-sdk/xdr';

export interface StellarContractEvent {
  readonly id: string;
  readonly type: 'contract' | 'system';
  readonly ledger: number;
  readonly ledgerClosedAt: string;
  readonly transactionIndex: number;
  readonly operationIndex: number;
  readonly txHash: string;
  readonly contractId: string | null;
  readonly topics: readonly ScVal[];
  readonly value: ScVal;
  readonly inSuccessfulContractCall?: boolean;
}

export interface SacEventExpectations {
  readonly assetContractId: string;
  readonly destinationContractId: string;
}

export type SacIgnoredReason =
  | 'not_contract_event'
  | 'other_asset_contract'
  | 'unsuccessful_call'
  | 'not_transfer'
  | 'other_destination_contract'
  | 'plain_transfer';

export interface SacTransferPayment {
  readonly eventId: string;
  readonly ledger: number;
  readonly ledgerClosedAt: string;
  readonly txHash: string;
  readonly transactionIndex: number;
  readonly operationIndex: number;
  readonly assetContractId: string;
  readonly contractId: string;
  readonly fromAddress: string;
  readonly amountMinor: I128Amount;
  readonly muxedId: Uint64String;
}

export type SacEventClassification =
  | { readonly kind: 'ignored'; readonly reason: SacIgnoredReason }
  | { readonly kind: 'transfer'; readonly payment: SacTransferPayment };

export class SacEventError extends Error {
  readonly code = 'INVALID_SAC_EVENT';

  constructor(message: string) {
    super(message);
    this.name = 'SacEventError';
  }
}

function malformed(detail: string): never {
  throw new SacEventError(`Malformed SAC transfer event: ${detail}`);
}

function decodeSymbol(topic: ScVal, detail: string): string {
  if (topic.type !== 'scvSymbol') {
    malformed(detail);
  }
  return topic.sym.toString();
}

function decodeAddress(topic: ScVal, detail: string): Address {
  if (topic.type !== 'scvAddress') {
    malformed(detail);
  }
  try {
    return Address.fromScVal(topic);
  } catch {
    malformed(detail);
  }
}

function decodeNative(value: ScVal, detail: string): unknown {
  try {
    return scValToNative(value);
  } catch {
    malformed(detail);
  }
}

/**
 * Classifies an event emitted by the configured SAC contract.
 *
 * Unrelated events are returned as `ignored` without error. A `transfer` event
 * that targets the configured destination contract is decoded strictly; any
 * malformed field throws `SacEventError` so ingestion fails closed. Extra data
 * map keys are ignored as permitted by SEP-41. No ScVal payload or rejected
 * value is echoed in an error message.
 */
export function parseSacTransferEvent(
  event: StellarContractEvent,
  expected: SacEventExpectations,
): SacEventClassification {
  if (event.type !== 'contract') {
    return { kind: 'ignored', reason: 'not_contract_event' };
  }

  if (event.contractId !== expected.assetContractId) {
    return { kind: 'ignored', reason: 'other_asset_contract' };
  }

  if (event.inSuccessfulContractCall === false) {
    return { kind: 'ignored', reason: 'unsuccessful_call' };
  }

  if (event.topics.length === 0) {
    malformed('missing event topics');
  }

  const eventName = decodeSymbol(event.topics[0] as ScVal, 'event name is not a symbol');
  if (eventName !== 'transfer') {
    return { kind: 'ignored', reason: 'not_transfer' };
  }

  if (event.topics.length < 3 || event.topics.length > 4) {
    malformed('unexpected number of topics');
  }

  const from = decodeAddress(event.topics[1] as ScVal, 'source topic is not an address');
  const to = decodeAddress(event.topics[2] as ScVal, 'destination topic is not an address');

  if (to.type !== 'contract' || to.toString() !== expected.destinationContractId) {
    return { kind: 'ignored', reason: 'other_destination_contract' };
  }

  // Current SAC events append a SEP-11 asset string as a fourth topic; the
  // three-topic CAP-84 form is also accepted.
  if (event.topics.length === 4) {
    const assetTopic = event.topics[3] as ScVal;
    if (assetTopic.type !== 'scvString') {
      malformed('asset topic is not a string');
    }
  }

  const value = event.value;
  if (value.type === 'scvI128') {
    return { kind: 'ignored', reason: 'plain_transfer' };
  }
  if (value.type !== 'scvMap' || !value.map) {
    malformed('value is not a map');
  }

  let amountMinor: I128Amount | undefined;
  let muxedId: Uint64String | undefined;
  let sawAmount = false;
  let sawMuxedId = false;

  for (const entry of value.map) {
    if (entry.key.type !== 'scvSymbol') {
      continue;
    }

    const key = entry.key.sym.toString();

    if (key === 'amount') {
      if (sawAmount) {
        malformed('duplicate amount key');
      }
      sawAmount = true;

      if (entry.val.type !== 'scvI128') {
        malformed('amount is not an i128');
      }
      const native = decodeNative(entry.val, 'amount could not be decoded');
      if (typeof native !== 'bigint') {
        malformed('amount did not decode to an integer');
      }
      try {
        amountMinor = parsePositiveI128(native.toString());
      } catch {
        malformed('amount is invalid');
      }
    } else if (key === 'to_muxed_id') {
      if (sawMuxedId) {
        malformed('duplicate to_muxed_id key');
      }
      sawMuxedId = true;

      if (entry.val.type !== 'scvU64') {
        malformed('to_muxed_id is not a u64');
      }
      const native = decodeNative(entry.val, 'to_muxed_id could not be decoded');
      if (typeof native !== 'bigint') {
        malformed('to_muxed_id did not decode to an integer');
      }
      try {
        muxedId = parseUint64(native.toString());
      } catch {
        malformed('to_muxed_id is invalid');
      }
    }
  }

  if (!sawMuxedId) {
    return { kind: 'ignored', reason: 'plain_transfer' };
  }

  if (!amountMinor || !muxedId) {
    malformed('map is missing a required field');
  }

  const fromAddress = from.toString();
  if (
    from.type !== 'account' &&
    from.type !== 'contract' &&
    from.type !== 'muxedAccount' &&
    from.type !== 'muxedContract'
  ) {
    malformed('source address type is unsupported');
  }

  return {
    kind: 'transfer',
    payment: {
      eventId: event.id,
      ledger: event.ledger,
      ledgerClosedAt: event.ledgerClosedAt,
      txHash: event.txHash,
      transactionIndex: event.transactionIndex,
      operationIndex: event.operationIndex,
      assetContractId: expected.assetContractId,
      contractId: to.toString(),
      fromAddress,
      amountMinor,
      muxedId,
    },
  };
}
