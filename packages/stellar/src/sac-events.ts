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
  | 'other_parties'
  | 'self_transfer'
  | 'zero_amount';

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

/** Money that moved without identifying a deposit address. */
export interface SacMovement {
  readonly eventId: string;
  readonly ledger: number;
  readonly ledgerClosedAt: string;
  readonly txHash: string;
  readonly assetContractId: string;
  readonly contractId: string;
  /**
   * `in` is a deposit to the bare `C...` address, `out` was sent by the contract,
   * and `clawback` was taken from it by the asset's issuer.
   */
  readonly direction: 'in' | 'out' | 'clawback';
  readonly counterparty: string;
  readonly amountMinor: I128Amount;
}

export type SacEventClassification =
  | { readonly kind: 'ignored'; readonly reason: SacIgnoredReason }
  | { readonly kind: 'transfer'; readonly payment: SacTransferPayment }
  | { readonly kind: 'movement'; readonly movement: SacMovement };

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

function decodeInteger(value: ScVal, type: 'scvI128' | 'scvU64', detail: string): bigint {
  if (value.type !== type) {
    malformed(detail);
  }
  const native = decodeNative(value, detail);
  if (typeof native !== 'bigint') {
    malformed(detail);
  }
  return native;
}

/** The issuer's account, from the SEP-11 name of an issued asset: `USDC:G...`. */
function decodeIssuer(topic: ScVal): string {
  if (topic.type !== 'scvString') {
    malformed('asset topic is not a string');
  }
  const issuer = topic.str.toString().split(':')[1] ?? '';
  try {
    return new Address(issuer).toString();
  } catch {
    malformed('asset topic does not name an issuer');
  }
}

interface SacParties {
  readonly from: string;
  readonly to: string;
}

/**
 * Reads who sent and who received. The asset contract has a name of its own for
 * a transfer that involves the asset's issuer, who creates what it sends and
 * destroys what it receives or claws back: `mint`, `burn` and `clawback` name
 * only the other side.
 */
function decodeParties(
  eventName: string,
  topics: readonly ScVal[],
  treasury: string,
): SacParties | SacIgnoredReason {
  const party = (index: number, detail: string) =>
    decodeAddress(topics[index] as ScVal, detail).toString();

  if (eventName === 'mint' || eventName === 'burn' || eventName === 'clawback') {
    if (topics.length !== 3) {
      malformed('unexpected number of topics');
    }
    const holder = party(1, 'holder topic is not an address');
    if (holder !== treasury) {
      return 'other_parties';
    }
    const issuer = decodeIssuer(topics[2] as ScVal);
    return eventName === 'mint' ? { from: issuer, to: holder } : { from: holder, to: issuer };
  }

  if (eventName !== 'transfer') {
    return 'not_transfer';
  }
  if (topics.length < 3 || topics.length > 4) {
    malformed('unexpected number of topics');
  }
  const from = party(1, 'source topic is not an address');
  const to = party(2, 'destination topic is not an address');
  if (from !== treasury && to !== treasury) {
    return 'other_parties';
  }
  if (from === to) {
    return 'self_transfer';
  }
  // Current SAC events append a SEP-11 asset string as a fourth topic; the
  // three-topic CAP-84 form is also accepted.
  if (topics.length === 4 && (topics[3] as ScVal).type !== 'scvString') {
    malformed('asset topic is not a string');
  }
  return { from, to };
}

/**
 * Reads transfer data, which is a bare `i128` or a map with `amount` and an
 * optional `to_muxed_id`. SEP-41 permits extra map keys, so they are skipped.
 */
function decodeTransferData(value: ScVal): { amount: bigint; muxedId: bigint | null } {
  if (value.type === 'scvI128') {
    return { amount: decodeInteger(value, 'scvI128', 'amount is not an i128'), muxedId: null };
  }
  if (value.type !== 'scvMap' || !value.map) {
    malformed('value is not a map');
  }

  let amount: bigint | null = null;
  let muxedId: bigint | null = null;

  for (const entry of value.map) {
    if (entry.key.type !== 'scvSymbol') {
      continue;
    }
    const key = entry.key.sym.toString();
    if (key === 'amount') {
      if (amount !== null) {
        malformed('duplicate amount key');
      }
      amount = decodeInteger(entry.val, 'scvI128', 'amount is not an i128');
    } else if (key === 'to_muxed_id') {
      if (muxedId !== null) {
        malformed('duplicate to_muxed_id key');
      }
      muxedId = decodeInteger(entry.val, 'scvU64', 'to_muxed_id is not a u64');
    }
  }

  if (amount === null) {
    malformed('map is missing the amount');
  }
  return { amount, muxedId };
}

/**
 * Classifies an event emitted by the configured SAC contract.
 *
 * Transfers that do not touch the pooled contract are ignored. Transfers that
 * do are decoded strictly, and a malformed field throws `SacEventError` so
 * ingestion stops instead of skipping money. No rejected value is echoed in an
 * error message.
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
  const parties = decodeParties(eventName, event.topics, expected.destinationContractId);
  if (typeof parties === 'string') {
    return { kind: 'ignored', reason: parties };
  }
  const { from, to } = parties;

  const { amount, muxedId } = decodeTransferData(event.value);

  // The SAC accepts zero-value transfers from anyone. Treating one as malformed
  // would let any account halt ingestion.
  if (amount === 0n) {
    return { kind: 'ignored', reason: 'zero_amount' };
  }

  let amountMinor: I128Amount;
  try {
    amountMinor = parsePositiveI128(amount.toString());
  } catch {
    malformed('amount is invalid');
  }

  const shared = {
    eventId: event.id,
    ledger: event.ledger,
    ledgerClosedAt: event.ledgerClosedAt,
    txHash: event.txHash,
    assetContractId: expected.assetContractId,
    contractId: expected.destinationContractId,
    amountMinor,
  };

  if (from === expected.destinationContractId) {
    const direction = eventName === 'clawback' ? 'clawback' : 'out';
    return { kind: 'movement', movement: { ...shared, direction, counterparty: to } };
  }
  if (muxedId === null) {
    return { kind: 'movement', movement: { ...shared, direction: 'in', counterparty: from } };
  }

  return {
    kind: 'transfer',
    payment: {
      ...shared,
      transactionIndex: event.transactionIndex,
      operationIndex: event.operationIndex,
      fromAddress: from,
      muxedId: parseUint64(muxedId.toString()),
    },
  };
}
