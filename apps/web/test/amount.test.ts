import { describe, expect, it } from 'vitest';

import {
  compareDecimalStrings,
  formatAmount,
  formatDate,
  formatDateTime,
  formatRelativeTime,
  groupDecimalString,
  parseAmountToMinor,
  paymentProgressLabel,
  paymentProgressPercent,
  subtractDecimalStrings,
  sumDecimalStrings,
  truncateMiddle,
} from '../src/lib/amount.js';

describe('exact amount helpers', () => {
  it('groups canonical decimals without number conversion', () => {
    expect(groupDecimalString('0')).toBe('0');
    expect(groupDecimalString('123')).toBe('123');
    expect(groupDecimalString('1234')).toBe('1,234');
    expect(groupDecimalString('9007199254740993')).toBe('9,007,199,254,740,993');
    expect(groupDecimalString('170141183460469231731687303715884105727')).toBe(
      '170,141,183,460,469,231,731,687,303,715,884,105,727',
    );
    expect(groupDecimalString('01')).toBe('01');
    expect(groupDecimalString('-1')).toBe('-1');
  });

  it('sums and subtracts exact integers above Number.MAX_SAFE_INTEGER', () => {
    expect(sumDecimalStrings(['9007199254740993', '9007199254740993', '1'])).toBe(
      '18014398509481987',
    );
    expect(sumDecimalStrings([])).toBe('0');
    expect(sumDecimalStrings(['1', 'not-a-number', '2'])).toBe('3');
    expect(subtractDecimalStrings('1000', '400')).toBe('600');
    expect(subtractDecimalStrings('400', '1000')).toBe('0');
    expect(subtractDecimalStrings('bad', '1')).toBe('0');
  });

  it('compares canonical decimals by length and value', () => {
    expect(compareDecimalStrings('10', '9')).toBe(1);
    expect(compareDecimalStrings('9', '10')).toBe(-1);
    expect(compareDecimalStrings('10', '10')).toBe(0);
    expect(compareDecimalStrings('12', '11')).toBe(1);
  });

  it('computes bounded integer progress percentages', () => {
    expect(paymentProgressPercent('0', '1000')).toBe(0);
    expect(paymentProgressPercent('1', '1000')).toBe(0);
    expect(paymentProgressPercent('400', '1000')).toBe(40);
    expect(paymentProgressPercent('1000', '1000')).toBe(100);
    expect(paymentProgressPercent('1500', '1000')).toBe(100);
    expect(paymentProgressPercent('9007199254740993', '9007199254740993')).toBe(100);
    expect(paymentProgressPercent('1', '0')).toBe(0);
  });

  it('never shows a payment that arrived as 0%', () => {
    expect(paymentProgressLabel('0', '1000')).toBe('0%');
    expect(paymentProgressLabel('1', '1000')).toBe('<1%');
    expect(paymentProgressLabel('999', '1000')).toBe('99%');
    expect(paymentProgressLabel('1000', '1000')).toBe('100%');
  });

  it('formats base units with and without asset metadata', () => {
    expect(formatAmount('0', null)).toBe('0 base units');
    expect(formatAmount('10000000', null)).toBe('10,000,000 base units');
    expect(formatAmount('10000000', null, { includeCode: false })).toBe('10,000,000');
    expect(formatAmount('10000000', { code: 'XLM', decimals: 7 })).toBe('1.00 XLM');
    expect(formatAmount('123456789', { code: 'XLM', decimals: 7 })).toBe('12.3456789 XLM');
    expect(formatAmount('1234567890123456789012', { code: 'XLM', decimals: 7 })).toBe(
      '123,456,789,012,345.6789012 XLM',
    );
    expect(formatAmount('5', { code: 'USD', decimals: 2 })).toBe('0.05 USD');
    expect(formatAmount('42', { code: 'USDC', decimals: 0 })).toBe('42 USDC');
    expect(formatAmount('not-an-amount', null)).toBe('not-an-amount');
  });

  it('parses operator decimal input to exact base units', () => {
    expect(parseAmountToMinor('10', 7)).toEqual({ ok: true, amountMinor: '100000000' });
    expect(parseAmountToMinor('10.5', 7)).toEqual({ ok: true, amountMinor: '105000000' });
    expect(parseAmountToMinor('0.0000001', 7)).toEqual({ ok: true, amountMinor: '1' });
    expect(parseAmountToMinor(' 1.2300000 ', 7)).toEqual({ ok: true, amountMinor: '12300000' });
    expect(parseAmountToMinor('42', 0)).toEqual({ ok: true, amountMinor: '42' });
    expect(parseAmountToMinor('170141183460469231731687303715884105727', 0)).toEqual({
      ok: true,
      amountMinor: '170141183460469231731687303715884105727',
    });
  });

  it.each([
    ['zero', '0', 7, 'zero'],
    ['zero with decimals', '0.0000000', 7, 'zero'],
    ['zero whole units', '0', 0, 'zero'],
    ['fractional zero-decimal', '1.5', 0, 'format'],
    ['leading zero', '01', 7, 'format'],
    ['leading decimal', '.5', 7, 'format'],
    ['trailing dot', '10.', 7, 'format'],
    ['too many decimals', '0.00000001', 7, 'format'],
    ['negative', '-1', 7, 'format'],
    ['plus sign', '+1', 7, 'format'],
    ['scientific notation', '1e7', 7, 'format'],
    ['empty', '', 7, 'format'],
    ['overflow', '170141183460469231731687303715884105728', 0, 'overflow'],
    ['overflow after scaling', '170141183460469231731687303715884105728', 7, 'overflow'],
  ])('rejects %s', (_label, input, decimals, reason) => {
    expect(parseAmountToMinor(input, decimals)).toEqual({ ok: false, reason });
  });

  it('formats canonical major strings and identifiers', () => {
    expect(truncateMiddle('GD66IDID76GFI3D7E3KQ4IKSZGA3YFQ764NGW4ULMN3JCM3RO4MPONIG')).toBe(
      'GD66IDID…MPONIG',
    );
    expect(truncateMiddle('short')).toBe('short');
  });

  it('formats UTC dates and relative times deterministically', () => {
    expect(formatDateTime('2026-12-16T12:00:00.000Z')).toBe('16 Dec 2026, 12:00 UTC');
    expect(formatDate('2026-12-16T12:00:00.000Z')).toBe('16 Dec 2026');
    expect(formatDateTime('invalid')).toBe('Unknown time');
    expect(formatDate('invalid')).toBe('Unknown date');
    const now = Date.parse('2026-12-16T12:10:00.000Z');
    expect(formatRelativeTime('2026-12-16T12:10:00.000Z', now)).toBe('just now');
    expect(formatRelativeTime('2026-12-16T12:09:15.000Z', now)).toBe('just now');
    expect(formatRelativeTime('2026-12-16T12:09:00.000Z', now)).toBe('1m ago');
    expect(formatRelativeTime('2026-12-16T12:05:00.000Z', now)).toBe('5m ago');
    expect(formatRelativeTime('2026-12-16T10:00:00.000Z', now)).toBe('2h ago');
    expect(formatRelativeTime('2026-12-14T12:00:00.000Z', now)).toBe('2d ago');
    expect(formatRelativeTime('2026-12-16T12:11:00.000Z', now)).toBe('just now');
    expect(formatRelativeTime('invalid', now)).toBe('unknown');
  });
});
