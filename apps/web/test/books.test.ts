import { describe, expect, it } from 'vitest';

import type { Books } from '../src/lib/api-client.js';
import { summarizeBooks, worstBooks } from '../src/lib/books.js';

function books(overrides: Partial<Books['ledger']>, balanceMinor = '0'): Books {
  return {
    status: 'balanced',
    contractId: 'C',
    assetContractId: 'C',
    ledger: {
      paymentsMinor: '0',
      untaggedDepositsMinor: '0',
      settledMinor: '0',
      refundedMinor: '0',
      clawedBackMinor: '0',
      expectedBalanceMinor: balanceMinor,
      ...overrides,
    },
    chain: { balanceMinor, lastModifiedLedger: 1, checkedAt: '2026-12-23T00:00:00.000Z' },
    treasury: null,
    differenceMinor: '0',
    verifiedThroughLedger: 2,
    movements: [],
  };
}

const percents = (value: Books) => summarizeBooks(value).parts.map(({ percent }) => percent);

describe('summarizeBooks', () => {
  it('fills the whole bar when every unit is accounted for', () => {
    const value = books(
      {
        paymentsMinor: '90',
        untaggedDepositsMinor: '10',
        settledMinor: '60',
        refundedMinor: '15',
      },
      '25',
    );
    expect(summarizeBooks(value).receivedMinor).toBe('100');
    expect(percents(value)).toEqual([60, 15, 25]);
  });

  it('names what the issuer clawed back only when there is any', () => {
    const labels = (value: Books) => summarizeBooks(value).parts.map(({ label }) => label);
    expect(labels(books({}))).toEqual(['Settled', 'Refunded', 'In the contract']);
    const clawedBack = books({ paymentsMinor: '100', clawedBackMinor: '40' }, '60');
    expect(labels(clawedBack)).toEqual([
      'Settled',
      'Refunded',
      'Clawed back by the issuer',
      'In the contract',
    ]);
    expect(percents(clawedBack)).toEqual([0, 0, 40, 60]);
  });

  it('leaves a gap when the chain holds less than the ledger expects', () => {
    const value = books({ paymentsMinor: '100' }, '80');
    expect(percents(value)).toEqual([0, 0, 80]);
  });

  it('survives an empty treasury and amounts beyond double precision', () => {
    expect(percents(books({}))).toEqual([0, 0, 0]);
    const huge = '170141183460469231731687303715884105727';
    expect(percents(books({ paymentsMinor: huge }, huge))).toEqual([0, 0, 100]);
  });

  it('says that the balance is unknown instead of zero before the first read', () => {
    const value = { ...books({ paymentsMinor: '100' }), chain: null, status: 'unchecked' as const };
    expect(summarizeBooks(value).parts.map(({ amountMinor }) => amountMinor)).toEqual([
      '0',
      '0',
      null,
    ]);
  });

  it('never calls unequal books a match', () => {
    expect(summarizeBooks({ ...books({}), status: 'mismatch' })).toMatchObject({ tone: 'danger' });
    expect(summarizeBooks({ ...books({}), status: 'unchecked' })).toMatchObject({
      tone: 'neutral',
    });
  });
});

describe('worstBooks', () => {
  it('lets one set of books that does not add up speak for all of them', () => {
    const [balanced, late, wrong] = (['balanced', 'catching_up', 'mismatch'] as const).map(
      (status) => ({ ...books({}), status }),
    ) as [Books, Books, Books];
    expect(worstBooks([balanced, balanced]).status).toBe('balanced');
    expect(worstBooks([balanced, late]).status).toBe('catching_up');
    expect(worstBooks([late, wrong, balanced]).status).toBe('mismatch');
  });
});
