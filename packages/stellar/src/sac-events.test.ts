import { Address, Keypair, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import type { ScVal } from '@stellar/stellar-sdk/xdr';
import { describe, expect, it } from 'vitest';

import { type StellarContractEvent, SacEventError, parseSacTransferEvent } from './index.js';

const ASSET_SAC = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
const DESTINATION_CONTRACT = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4';
const OTHER_CONTRACT = 'CABAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAFNSZ';
const FROM_ACCOUNT = 'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ';
const FROM_CONTRACT = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

function symbolTopic(value: string): ScVal {
  return xdr.ScVal.scvSymbol(value);
}

function addressTopic(address: string): ScVal {
  return new Address(address).toScVal();
}

function transferValue(amount: bigint, muxedId?: bigint): ScVal {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol('amount'),
      val: nativeToScVal(amount, { type: 'i128' }),
    }),
    ...(muxedId === undefined
      ? []
      : [
          new xdr.ScMapEntry({
            key: xdr.ScVal.scvSymbol('to_muxed_id'),
            val: nativeToScVal(muxedId, { type: 'u64' }),
          }),
        ]),
  ]);
}

function mapEntries(value: ScVal) {
  if (value.type !== 'scvMap' || !value.map) {
    throw new Error('Expected an ScVal map in test fixture');
  }
  return value.map;
}

function makeEvent(overrides: Partial<StellarContractEvent> = {}): StellarContractEvent {
  return {
    id: '0000000000001234567-0000000001',
    type: 'contract',
    ledger: 12345,
    ledgerClosedAt: '2026-12-16T00:00:00Z',
    transactionIndex: 2,
    operationIndex: 1,
    txHash: 'abc123',
    contractId: ASSET_SAC,
    topics: [
      symbolTopic('transfer'),
      addressTopic(FROM_ACCOUNT),
      addressTopic(DESTINATION_CONTRACT),
      xdr.ScVal.scvString('native'),
    ],
    value: transferValue(10_000_000n, 42n),
    ...overrides,
  };
}

const expected = { assetContractId: ASSET_SAC, destinationContractId: DESTINATION_CONTRACT };

function expectMalformed(event: StellarContractEvent): SacEventError {
  try {
    parseSacTransferEvent(event, expected);
  } catch (error) {
    expect(error).toBeInstanceOf(SacEventError);
    const sacError = error as SacEventError;
    expect(sacError.name).toBe('SacEventError');
    expect(sacError.code).toBe('INVALID_SAC_EVENT');
    return sacError;
  }
  throw new Error('Expected parseSacTransferEvent to reject the event');
}

describe('parseSacTransferEvent', () => {
  it('decodes a SAC transfer with four topics and a muxed identifier exactly', () => {
    expect(parseSacTransferEvent(makeEvent(), expected)).toEqual({
      kind: 'transfer',
      payment: {
        eventId: '0000000000001234567-0000000001',
        ledger: 12345,
        ledgerClosedAt: '2026-12-16T00:00:00Z',
        txHash: 'abc123',
        transactionIndex: 2,
        operationIndex: 1,
        assetContractId: ASSET_SAC,
        contractId: DESTINATION_CONTRACT,
        fromAddress: FROM_ACCOUNT,
        amountMinor: '10000000',
        muxedId: '42',
      },
    });
  });

  it('accepts the three-topic CAP-84 shape and non-native SEP-11 string topic', () => {
    const threeTopics = makeEvent({
      topics: [
        symbolTopic('transfer'),
        addressTopic(FROM_CONTRACT),
        addressTopic(DESTINATION_CONTRACT),
      ],
    });
    expect(parseSacTransferEvent(threeTopics, expected)).toMatchObject({
      kind: 'transfer',
      payment: { fromAddress: FROM_CONTRACT },
    });

    const classicAsset = makeEvent({
      topics: [
        symbolTopic('transfer'),
        addressTopic(FROM_ACCOUNT),
        addressTopic(DESTINATION_CONTRACT),
        xdr.ScVal.scvString('USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'),
      ],
    });
    expect(parseSacTransferEvent(classicAsset, expected)).toMatchObject({ kind: 'transfer' });
  });

  it('preserves the uint64 max identifier without converting it to a number', () => {
    const result = parseSacTransferEvent(
      makeEvent({ value: transferValue(1n, 18_446_744_073_709_551_615n) }),
      expected,
    );
    expect(result.kind).toBe('transfer');
    if (result.kind === 'transfer') {
      expect(result.payment.muxedId).toBe('18446744073709551615');
      expect(typeof result.payment.muxedId).toBe('string');
    }
  });

  it('ignores unrelated events without error', () => {
    const otherAsset = makeEvent({ contractId: OTHER_CONTRACT });
    expect(parseSacTransferEvent(otherAsset, expected)).toEqual({
      kind: 'ignored',
      reason: 'other_asset_contract',
    });

    const systemEvent = makeEvent({ type: 'system' });
    expect(parseSacTransferEvent(systemEvent, expected)).toEqual({
      kind: 'ignored',
      reason: 'not_contract_event',
    });

    const mint = makeEvent({ topics: [symbolTopic('mint'), addressTopic(DESTINATION_CONTRACT)] });
    expect(parseSacTransferEvent(mint, expected)).toEqual({
      kind: 'ignored',
      reason: 'not_transfer',
    });

    const otherDestination = makeEvent({
      topics: [symbolTopic('transfer'), addressTopic(FROM_ACCOUNT), addressTopic(OTHER_CONTRACT)],
    });
    expect(parseSacTransferEvent(otherDestination, expected)).toEqual({
      kind: 'ignored',
      reason: 'other_parties',
    });

    // An account destination cannot match the configured pooled contract.
    const accountDestination = makeEvent({
      topics: [symbolTopic('transfer'), addressTopic(FROM_ACCOUNT), addressTopic(FROM_ACCOUNT)],
    });
    expect(parseSacTransferEvent(accountDestination, expected)).toEqual({
      kind: 'ignored',
      reason: 'other_parties',
    });
  });

  it('reports deposits without a muxed id as untagged movements', () => {
    for (const value of [nativeToScVal(100n, { type: 'i128' }), transferValue(100n)]) {
      expect(parseSacTransferEvent(makeEvent({ value }), expected)).toMatchObject({
        kind: 'movement',
        movement: { direction: 'in', counterparty: FROM_ACCOUNT, amountMinor: '100' },
      });
    }
  });

  it('reports transfers from the pooled contract as outgoing movements', () => {
    const topics = [
      symbolTopic('transfer'),
      addressTopic(DESTINATION_CONTRACT),
      addressTopic(FROM_ACCOUNT),
    ];
    // A refund to a muxed account also carries `to_muxed_id`. It is not a deposit.
    for (const value of [transferValue(75n), transferValue(75n, 9n)]) {
      expect(parseSacTransferEvent(makeEvent({ topics, value }), expected)).toMatchObject({
        kind: 'movement',
        movement: { direction: 'out', counterparty: FROM_ACCOUNT, amountMinor: '75' },
      });
    }
  });

  it('ignores self transfers and unsuccessful contract calls', () => {
    const self = makeEvent({
      topics: [
        symbolTopic('transfer'),
        addressTopic(DESTINATION_CONTRACT),
        addressTopic(DESTINATION_CONTRACT),
      ],
    });
    expect(parseSacTransferEvent(self, expected)).toEqual({
      kind: 'ignored',
      reason: 'self_transfer',
    });
    expect(parseSacTransferEvent(makeEvent({ inSuccessfulContractCall: false }), expected)).toEqual(
      { kind: 'ignored', reason: 'unsuccessful_call' },
    );
  });

  it('ignores zero-value transfers, which anyone can send', () => {
    // Testnet tx d8bdb987d1bb45e6487979de04fda792de802c22bb7c8532118becefe5398ebe
    expect(parseSacTransferEvent(makeEvent({ value: transferValue(0n, 777n) }), expected)).toEqual({
      kind: 'ignored',
      reason: 'zero_amount',
    });
  });

  it('ignores unrelated extra map keys but rejects duplicate or invalid required keys', () => {
    const withExtra = xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('memo_hint'),
        val: nativeToScVal('ignored', { type: 'string' }),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('amount'),
        val: nativeToScVal(500n, { type: 'i128' }),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('to_muxed_id'),
        val: nativeToScVal(7n, { type: 'u64' }),
      }),
    ]);
    expect(parseSacTransferEvent(makeEvent({ value: withExtra }), expected)).toMatchObject({
      kind: 'transfer',
      payment: { amountMinor: '500', muxedId: '7' },
    });

    const duplicateId = xdr.ScVal.scvMap([
      ...mapEntries(transferValue(500n, 7n)),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('to_muxed_id'),
        val: nativeToScVal(8n, { type: 'u64' }),
      }),
    ]);
    expectMalformed(makeEvent({ value: duplicateId }));

    const negativeAmount = makeEvent({
      value: xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol('amount'),
          val: nativeToScVal(-1n, { type: 'i128' }),
        }),
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol('to_muxed_id'),
          val: nativeToScVal(1n, { type: 'u64' }),
        }),
      ]),
    });
    expectMalformed(negativeAmount);
  });

  it('rejects malformed matching transfer events fail-closed', () => {
    expectMalformed(
      makeEvent({
        topics: [symbolTopic('transfer'), addressTopic(FROM_ACCOUNT)],
      }),
    );
    expectMalformed(
      makeEvent({
        topics: [
          symbolTopic('transfer'),
          addressTopic(FROM_ACCOUNT),
          addressTopic(DESTINATION_CONTRACT),
          nativeToScVal(1, { type: 'u32' }) as ScVal,
        ],
      }),
    );
    expectMalformed(
      makeEvent({
        topics: [
          symbolTopic('transfer'),
          xdr.ScVal.scvSymbol('not-an-address'),
          addressTopic(DESTINATION_CONTRACT),
        ],
      }),
    );
    expectMalformed(
      makeEvent({
        value: xdr.ScVal.scvMap([
          new xdr.ScMapEntry({
            key: xdr.ScVal.scvSymbol('to_muxed_id'),
            val: nativeToScVal(1n, { type: 'u64' }),
          }),
        ]),
      }),
    );
    expectMalformed(
      makeEvent({
        value: xdr.ScVal.scvMap([
          new xdr.ScMapEntry({
            key: xdr.ScVal.scvSymbol('amount'),
            val: nativeToScVal(10n, { type: 'i128' }),
          }),
          new xdr.ScMapEntry({
            key: xdr.ScVal.scvSymbol('to_muxed_id'),
            val: nativeToScVal(10n, { type: 'i64' }),
          }),
        ]),
      }),
    );
    expectMalformed(makeEvent({ value: nativeToScVal('not-amount', { type: 'string' }) }));
  });

  it('rejects malformed events from the configured asset contract without echoing data', () => {
    const event = makeEvent({
      topics: [
        symbolTopic('transfer'),
        addressTopic(FROM_ACCOUNT),
        addressTopic(DESTINATION_CONTRACT),
      ],
      value: xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol('to_muxed_id'),
          val: nativeToScVal(1n, { type: 'u64' }),
        }),
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol('amount'),
          val: nativeToScVal('sensitive-amount-value', { type: 'string' }),
        }),
      ]),
    });
    const error = expectMalformed(event);
    expect(error.message).not.toContain('sensitive-amount-value');
  });

  it('accepts a real keypair account as from and canonicalizes it', () => {
    const keypair = Keypair.random();
    const event = makeEvent({
      topics: [
        symbolTopic('transfer'),
        addressTopic(keypair.publicKey()),
        addressTopic(DESTINATION_CONTRACT),
      ],
    });
    const parsed = parseSacTransferEvent(event, expected);
    expect(parsed.kind).toBe('transfer');
    if (parsed.kind === 'transfer') {
      expect(parsed.payment.fromAddress).toBe(keypair.publicKey());
    }
  });
});
