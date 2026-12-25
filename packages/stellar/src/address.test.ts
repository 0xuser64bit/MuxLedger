import { describe, expect, it } from 'vitest';

import {
  StellarAddressError,
  formatMuxedContractAddress,
  isContractAddress,
} from './index.js';

// Fixtures verified against @stellar/stellar-sdk 17.5.0 and Stellar docs.
const ACCOUNT = 'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ';
const MUXED_ACCOUNT = 'MA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAABUTGI4';
const CONTRACT = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM';
const W_ZERO = 'WAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAAADTUC';
const W_SEVEN = 'WAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAAA4ADC';
const W_MAX = 'WAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD7777777777774DOO';

describe('isContractAddress', () => {
  it('accepts only SDK-validated C addresses', () => {
    expect(isContractAddress(CONTRACT)).toBe(true);
    expect(isContractAddress(ACCOUNT)).toBe(false);
    expect(isContractAddress(MUXED_ACCOUNT)).toBe(false);
    expect(isContractAddress(W_SEVEN)).toBe(false);
    expect(isContractAddress('CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')).toBe(false);
    expect(isContractAddress(CONTRACT.slice(0, -1) + 'N')).toBe(false);
    expect(isContractAddress(null)).toBe(false);
    expect(isContractAddress(123)).toBe(false);
  });
});

describe('formatMuxedContractAddress', () => {
  it.each([
    ['zero', '0', W_ZERO],
    ['seven', '7', W_SEVEN],
    ['uint64 max', '18446744073709551615', W_MAX],
  ])('formats %s into the canonical CAP-84 W address', (_label, id, expectedAddress) => {
    expect(formatMuxedContractAddress(CONTRACT, id)).toBe(expectedAddress);
  });

  it('rejects invalid contracts or non-canonical identifiers with a safe error', () => {
    for (const args of [
      [ACCOUNT, '1'],
      [W_SEVEN, '1'],
      [CONTRACT, '01'],
      [CONTRACT, '-1'],
      [CONTRACT, '18446744073709551616'],
      [CONTRACT, 7],
      [CONTRACT, 7n],
      [null, '1'],
    ] as const) {
      expect(() => formatMuxedContractAddress(args[0], args[1])).toThrow(StellarAddressError);
    }

    try {
      formatMuxedContractAddress('INVALID-SECRET-CONTRACT', 'INVALID-SECRET-ID');
      throw new Error('Expected an error');
    } catch (error) {
      expect(error).toBeInstanceOf(StellarAddressError);
      expect((error as Error).message).not.toContain('INVALID-SECRET');
    }
  });
});
