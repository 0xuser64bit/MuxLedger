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

    const approval = makeEvent({
      topics: [symbolTopic('approve'), addressTopic(DESTINATION_CONTRACT)],
    });
    expect(parseSacTransferEvent(approval, expected)).toEqual({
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

  describe('when the asset issuer is one side of the transfer', () => {
    const ISSUER = 'GCF4FPA474NMGHSW7LSYOYRXAOGHOD7MWIPXV4Q5R326AMCVYNOBYDB4';
    const asset = xdr.ScVal.scvString(`TUSD:${ISSUER}`);
    const amount = nativeToScVal(100n, { type: 'i128' });
    const event = (name: string, party: string, value: ScVal, assetTopic: ScVal = asset) =>
      parseSacTransferEvent(
        makeEvent({ topics: [symbolTopic(name), addressTopic(party), assetTopic], value }),
        expected,
      );

    // The asset contract announces these as `mint` and `burn`, not as `transfer`.
    // Testnet tx cd8b0ff6d68999c84cf0c5e3578fdfb1679e7b48d791fe720b4cbc38920203c5
    it('credits a payment by the issuer', () => {
      expect(event('mint', DESTINATION_CONTRACT, transferValue(5_000_000n, 77n))).toMatchObject({
        kind: 'transfer',
        payment: { fromAddress: ISSUER, amountMinor: '5000000', muxedId: '77' },
      });
    });

    it('reports a deposit by the issuer without a muxed id as untagged', () => {
      expect(event('mint', DESTINATION_CONTRACT, amount)).toMatchObject({
        kind: 'movement',
        movement: { direction: 'in', counterparty: ISSUER, amountMinor: '100' },
      });
    });

    // Testnet tx f51515c04acba45689fd129430588cc7b67023edd57ce6d12112e7ad019b2f51
    it('reports money sent to the issuer as outgoing', () => {
      expect(event('burn', DESTINATION_CONTRACT, amount)).toMatchObject({
        kind: 'movement',
        movement: { direction: 'out', counterparty: ISSUER, amountMinor: '100' },
      });
    });

    // Testnet tx 701aeae8cae22cd252e6b46b68d7a2da1b74741fa843e710a56afca44abd1185
    it('reports money the issuer took back as a clawback', () => {
      expect(event('clawback', DESTINATION_CONTRACT, amount)).toMatchObject({
        kind: 'movement',
        movement: { direction: 'clawback', counterparty: ISSUER, amountMinor: '100' },
      });
    });

    it('ignores what the issuer does with others', () => {
      for (const name of ['mint', 'burn', 'clawback']) {
        expect(event(name, OTHER_CONTRACT, amount)).toEqual({
          kind: 'ignored',
          reason: 'other_parties',
        });
      }
    });

    it('stops when it cannot tell who the issuer is', () => {
      for (const topic of [xdr.ScVal.scvString('native'), symbolTopic('TUSD')]) {
        expect(() => event('mint', DESTINATION_CONTRACT, amount, topic)).toThrow(SacEventError);
      }
      expectMalformed(
        makeEvent({ topics: [symbolTopic('mint'), addressTopic(DESTINATION_CONTRACT)] }),
      );
    });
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
