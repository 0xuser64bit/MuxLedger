import { Address, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';

import { SacEventError, parseTreasuryRefundEvent, paymentRef } from './index.js';
import { makeTestRefundEvent } from './testing.js';

const TREASURY = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM';
const ASSET = 'CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526';
const expected = { contractId: TREASURY, assetContractId: ASSET };

describe('parseTreasuryRefundEvent', () => {
  it('links a refund to the payment it returns', () => {
    const event = makeTestRefundEvent({ paymentEventId: 'payment-1', amount: 25n });
    expect(parseTreasuryRefundEvent(event, expected)).toMatchObject({
      paymentRef: paymentRef('payment-1'),
      amountMinor: '25',
      assetContractId: ASSET,
    });
  });

  it('skips other contracts, other assets, and other treasury events', () => {
    const event = makeTestRefundEvent({ paymentEventId: 'payment-1' });
    expect(parseTreasuryRefundEvent({ ...event, contractId: ASSET }, expected)).toBeNull();
    expect(
      parseTreasuryRefundEvent(event, { contractId: TREASURY, assetContractId: TREASURY }),
    ).toBeNull();
    expect(
      parseTreasuryRefundEvent(
        { ...event, topics: [xdr.ScVal.scvSymbol('settled'), new Address(ASSET).toScVal()] },
        expected,
      ),
    ).toBeNull();
  });

  it('fails closed on a malformed refund', () => {
    const event = makeTestRefundEvent({ paymentEventId: 'payment-1' });
    expect(() =>
      parseTreasuryRefundEvent({ ...event, value: nativeToScVal(1, { type: 'u32' }) }, expected),
    ).toThrow(SacEventError);
  });
});
