import { describe, expect, it } from 'vitest';

import { DomainError, UINT64_MAX, isUint64, parseUint64 } from './index.js';

function expectInvalidUint64(value: unknown): DomainError {
  try {
    parseUint64(value);
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toBeInstanceOf(Error);
    const domainError = error as DomainError;
    expect(domainError.name).toBe('DomainError');
    expect(domainError.code).toBe('INVALID_UINT64');
    return domainError;
  }
  throw new Error('Expected parseUint64 to reject the value');
}

describe('parseUint64', () => {
  it.each([
    ['0', '0'],
    ['1', '1'],
    ['7', '7'],
    ['420', '420'],
    ['18446744073709551614', '18446744073709551614'],
    ['18446744073709551615', '18446744073709551615'],
  ])('accepts canonical decimal %s and returns it unchanged as a string', (input, expected) => {
    const parsed = parseUint64(input);

    expect(parsed).toBe(expected);
    expect(typeof parsed).toBe('string');
  });

  it('accepts the largest 19-digit value without precision loss', () => {
    expect(parseUint64('9999999999999999999')).toBe('9999999999999999999');
  });

  it('exports the maximum uint64 as a validated canonical string', () => {
    expect(UINT64_MAX).toBe('18446744073709551615');
    expect(typeof UINT64_MAX).toBe('string');
  });

  it.each([
    ['empty string', ''],
    ['leading zero', '01'],
    ['multiple leading zeros', '0007'],
    ['negative value', '-1'],
    ['explicit plus sign', '+1'],
    ['decimal fraction', '1.0'],
    ['exponent notation', '1e3'],
    ['leading whitespace', ' 1'],
    ['trailing whitespace', '1 '],
    ['internal whitespace', '1 000'],
    ['non-ASCII digits', '١٢٣'],
    ['hexadecimal', '0x10'],
    ['overflow by one', '18446744073709551616'],
    ['far overflow', '99999999999999999999'],
    ['word', 'not-a-number'],
  ])('rejects %s', (_label, input) => {
    expectInvalidUint64(input);
  });

  it.each([
    ['number', 0],
    ['negative number', -1],
    ['unsafe integer', Number.MAX_SAFE_INTEGER + 1],
    ['bigint', 1n],
    ['null', null],
    ['undefined', undefined],
    ['boolean', true],
    ['object', { value: '1' }],
    ['array', ['1']],
  ])('rejects non-string input: %s', (_label, input) => {
    expectInvalidUint64(input);
  });

  it('does not echo rejected input in its error message', () => {
    const error = expectInvalidUint64('sensitive-user-input');

    expect(error.message).not.toContain('sensitive-user-input');
  });
});

describe('isUint64', () => {
  it('returns true only for canonical uint64 strings', () => {
    expect(isUint64('0')).toBe(true);
    expect(isUint64('18446744073709551615')).toBe(true);
    expect(isUint64('18446744073709551616')).toBe(false);
    expect(isUint64('01')).toBe(false);
    expect(isUint64(7)).toBe(false);
    expect(isUint64(null)).toBe(false);
  });
});
