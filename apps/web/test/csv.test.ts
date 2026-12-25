import { describe, expect, it } from 'vitest';

import { formatPlainAmount } from '../src/lib/amount.js';
import { parseInvoiceFilters, parsePaymentFilters } from '../src/lib/list-filters.js';
import { csvResponse, toCsv } from '../src/lib/server/csv.js';

const CUSTOMER = '0e2468ab-29e9-4ba3-80d9-d6c053bc3b4f';

describe('toCsv', () => {
  it('quotes separators, quotes and line breaks', () => {
    expect(
      toCsv(
        ['a', 'b'],
        [
          ['x,y', 'say "hi"\nbye'],
          [null, 7],
        ],
      ),
    ).toBe('\uFEFFa,b\r\n"x,y","say ""hi""\nbye"\r\n,7\r\n');
  });

  it.each(['=HYPERLINK("http://evil.test")', '+1', '-1', '@SUM(A1)', '\tx', '\r=1'])(
    'keeps a spreadsheet from running %j',
    (name) => {
      const row = toCsv(['name'], [[name]])
        .split('\r\n')
        .slice(1)
        .join('\r\n');
      expect(row).toMatch(/^"?'/);
    },
  );
});

describe('csvResponse', () => {
  const now = new Date('2026-12-25T23:00:00.000Z');
  const file = (total: number) =>
    csvResponse({ name: 'payments', total, header: ['a'], rows: [['1']] }, now).headers.get(
      'content-disposition',
    );

  it('says in the file name when rows are missing', () => {
    expect(file(1)).toBe('attachment; filename="muxledger-payments-2026-12-25.csv"');
    expect(file(9)).toBe('attachment; filename="muxledger-payments-2026-12-25-first-1-of-9.csv"');
  });
});

describe('formatPlainAmount', () => {
  const asset = { code: 'XLM', decimals: 7 };
  it.each([
    ['0', '0'],
    ['1', '0.0000001'],
    ['12500000', '1.25'],
    ['10000000', '1'],
    ['170141183460469231731687303715884105727', '17014118346046923173168730371588.4105727'],
  ])('writes %s base units as %s', (minor, expected) => {
    expect(formatPlainAmount(minor, asset)).toBe(expected);
  });

  it('leaves base units alone when no asset is configured', () => {
    expect(formatPlainAmount('1250', null)).toBe('1250');
  });
});

describe('list filters', () => {
  it('reads known values and drops everything else', () => {
    expect(parseInvoiceFilters({ q: '  INV ', customerId: CUSTOMER, status: 'paid' })).toEqual({
      q: 'INV',
      customerId: CUSTOMER,
      status: 'paid',
    });
    expect(parsePaymentFilters({ q: ' ', customerId: 'x', attribution: 'lost' })).toEqual({
      q: undefined,
      customerId: undefined,
      attribution: undefined,
    });
  });
});
