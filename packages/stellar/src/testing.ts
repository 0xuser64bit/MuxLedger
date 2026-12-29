import { Address, nativeToScVal, xdr } from '@stellar/stellar-sdk';

import type { StellarContractEvent } from './sac-events.js';
import { paymentRef } from './treasury-events.js';

/**
 * Test-only fixture builder for SAC contract events. Not imported by runtime
 * modules; exported through the `@muxledger/stellar/testing` subpath so API
 * tests can build real SDK ScVal events without importing the SDK directly.
 */
export interface TestSacTransferEventOptions {
  readonly id?: string;
  readonly ledger?: number;
  readonly ledgerClosedAt?: string;
  readonly txHash?: string;
  readonly transactionIndex?: number;
  readonly operationIndex?: number;
  readonly assetContractId?: string;
  readonly destinationContractId?: string;
  readonly fromAddress?: string;
  readonly amount?: bigint;
  readonly muxedId?: bigint | null;
  readonly includeAssetTopic?: boolean;
  readonly inSuccessfulContractCall?: boolean;
  readonly type?: 'contract' | 'system';
  readonly eventName?: string;
  /** Who issues the asset. Named by the events of transfers the issuer is part of. */
  readonly issuer?: string;
}

const DEFAULT_ASSET_CONTRACT_ID = 'CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526';
const DEFAULT_DESTINATION_CONTRACT_ID = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM';
const DEFAULT_FROM_ACCOUNT = 'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ';

export function makeTestSacTransferEvent(
  options: TestSacTransferEventOptions = {},
): StellarContractEvent {
  const assetContractId = options.assetContractId ?? DEFAULT_ASSET_CONTRACT_ID;
  const destinationContractId = options.destinationContractId ?? DEFAULT_DESTINATION_CONTRACT_ID;
  const fromAddress = options.fromAddress ?? DEFAULT_FROM_ACCOUNT;
  const amount = options.amount ?? 10_000_000n;
  const eventName = options.eventName ?? 'transfer';
  const muxedId = options.muxedId === undefined ? 42n : options.muxedId;

  const issuerIsParty = ['mint', 'burn', 'clawback'].includes(eventName);
  const topics = issuerIsParty
    ? [
        xdr.ScVal.scvSymbol(eventName),
        new Address(eventName === 'mint' ? destinationContractId : fromAddress).toScVal(),
        xdr.ScVal.scvString(`TUSD:${options.issuer ?? DEFAULT_FROM_ACCOUNT}`),
      ]
    : [
        xdr.ScVal.scvSymbol(eventName),
        new Address(fromAddress).toScVal(),
        new Address(destinationContractId).toScVal(),
        ...(options.includeAssetTopic === false ? [] : [xdr.ScVal.scvString('native')]),
      ];

  let value;
  if (muxedId === null) {
    value = nativeToScVal(amount, { type: 'i128' });
  } else {
    value = xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('amount'),
        val: nativeToScVal(amount, { type: 'i128' }),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('to_muxed_id'),
        val: nativeToScVal(muxedId, { type: 'u64' }),
      }),
    ]);
  }

  return {
    id: options.id ?? '0000000000001000000-0000000001',
    type: options.type ?? 'contract',
    ledger: options.ledger ?? 100,
    ledgerClosedAt: options.ledgerClosedAt ?? '2026-12-16T00:00:00Z',
    transactionIndex: options.transactionIndex ?? 1,
    operationIndex: options.operationIndex ?? 1,
    txHash: options.txHash ?? 'tx-hash-1',
    contractId: assetContractId,
    topics,
    value,
    ...(options.inSuccessfulContractCall === undefined
      ? {}
      : { inSuccessfulContractCall: options.inSuccessfulContractCall }),
  };
}

export interface TestRefundEventOptions {
  readonly id?: string;
  readonly ledger?: number;
  readonly txHash?: string;
  readonly assetContractId?: string;
  readonly paymentEventId: string;
  readonly toAddress?: string;
  readonly amount?: bigint;
}

/** Builds the `refunded` event the treasury contract publishes. */
export function makeTestRefundEvent(options: TestRefundEventOptions): StellarContractEvent {
  return {
    id: options.id ?? '0000000000001000001-0000000002',
    type: 'contract',
    ledger: options.ledger ?? 100,
    ledgerClosedAt: '2026-12-16T00:00:00Z',
    transactionIndex: 1,
    operationIndex: 1,
    txHash: options.txHash ?? 'tx-refund-1',
    contractId: DEFAULT_DESTINATION_CONTRACT_ID,
    topics: [
      xdr.ScVal.scvSymbol('refunded'),
      new Address(options.assetContractId ?? DEFAULT_ASSET_CONTRACT_ID).toScVal(),
      nativeToScVal(Buffer.from(paymentRef(options.paymentEventId), 'hex'), { type: 'bytes' }),
    ],
    value: xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('amount'),
        val: nativeToScVal(options.amount ?? 10_000_000n, { type: 'i128' }),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('to'),
        val: new Address(options.toAddress ?? DEFAULT_FROM_ACCOUNT).toScVal(),
      }),
    ]),
  };
}
