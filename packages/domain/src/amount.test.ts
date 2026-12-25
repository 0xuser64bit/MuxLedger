import { describe, expect, it } from 'vitest';

import {
  DomainError,
  calculateInvoiceBalanceFromPaidTotal,
  formatNonNegativeInteger,
  parsePositiveI128,
} from './index.js';

const MAX = '170141183460469231731687303715884105727';

function expectInvalidAmount(value: unknown): DomainError {
  try {
    parsePositiveI128(value);
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    const domainError = error as DomainError;
    expect(domainError.name).toBe('DomainError');
    expect(domainError.code).toBe('INVALID_I128');
    expect(domainError.message).not.toContain('sensitive');
    return domainError;
  }
  throw new Error('Expected parsePositiveI128 to reject the value');
}

describe('parsePositiveI128', () => {
  it.each([
    ['one', '1'],
    ['amount in base units', '10000000'],
    ['power of two', '170141183460469231731687303715884105727'],
    ['i128 max minus one', '170141183460469231731687303715884105726'],
  ])('accepts %s exactly', (_label, input) => {
    const parsed = parsePositiveI128(input);
    expect(parsed).toBe(input);
    expect(typeof parsed).toBe('string');
  });

  it.each([
    ['zero', '0'],
    ['leading zero', '01'],
    ['leading zeros', '0007'],
    ['negative', '-1'],
    ['explicit plus', '+1'],
    ['decimal fraction', '1.5'],
    ['exponent', '1e9'],
    ['leading whitespace', ' 1'],
    ['trailing whitespace', '1 '],
    ['overflow by one', '170141183460469231731687303715884105728'],
    ['far overflow', '999999999999999999999999999999999999999999'],
    ['hex', '0x10'],
    ['empty', ''],
    ['not a number', 'not-a-number-sensitive'],
  ])('rejects %s without echoing input', (_label, input) => {
    expectInvalidAmount(input);
  });

  it.each([
    ['number', 1],
    ['zero number', 0],
    ['floating number', 1.5],
    ['bigint', 1n],
    ['null', null],
    ['undefined', undefined],
    ['object', { amount: '1' }],
    ['array', ['1']],
  ])('rejects non-string input: %s', (_label, input) => {
    expectInvalidAmount(input);
  });
});

describe('formatNonNegativeInteger', () => {
  it('formats zero and large sums without precision loss', () => {
    expect(formatNonNegativeInteger(0n)).toBe('0');
    expect(formatNonNegativeInteger(340282366920938463463374607431768211454n)).toBe(
      '340282366920938463463374607431768211454',
    );
  });

  it('rejects negative values and non-bigint values', () => {
    for (const value of [-1n, 1, '1', null]) {
      expect(() => formatNonNegativeInteger(value as bigint)).toThrow(DomainError);
    }
  });
});

describe('calculateInvoiceBalanceFromPaidTotal', () => {
  it('derives statuses from an exact pre-aggregated non-negative total', () => {
    expect(calculateInvoiceBalanceFromPaidTotal('1000', '0')).toEqual({
      paidAmountMinor: '0',
      outstandingAmountMinor: '1000',
      status: 'unpaid',
    });
    expect(calculateInvoiceBalanceFromPaidTotal('1000', '550')).toEqual({
      paidAmountMinor: '550',
      outstandingAmountMinor: '450',
      status: 'partial',
    });
    expect(calculateInvoiceBalanceFromPaidTotal('1000', '1000').status).toBe('paid');
    expect(calculateInvoiceBalanceFromPaidTotal('1000', '1001')).toEqual({
      paidAmountMinor: '1001',
      outstandingAmountMinor: '0',
      status: 'overpaid',
    });
    expect(
      calculateInvoiceBalanceFromPaidTotal(MAX, '340282366920938463463374607431768211454'),
    ).toEqual({
      paidAmountMinor: '340282366920938463463374607431768211454',
      outstandingAmountMinor: '0',
      status: 'overpaid',
    });
  });

  it('rejects malformed expected and paid totals', () => {
    expect(() => calculateInvoiceBalanceFromPaidTotal('0', '0')).toThrow(DomainError);
    expect(() => calculateInvoiceBalanceFromPaidTotal('1', '01')).toThrow(DomainError);
    expect(() => calculateInvoiceBalanceFromPaidTotal('1', '-1')).toThrow(DomainError);
    expect(() => calculateInvoiceBalanceFromPaidTotal('1', 1)).toThrow(DomainError);
  });
});
