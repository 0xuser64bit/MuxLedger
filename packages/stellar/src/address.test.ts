import { describe, expect, it } from 'vitest';

import { StellarAddressError, parseStellarAddress } from './index.js';

// Fixtures verified against @stellar/stellar-sdk 17.5.0 and Stellar docs.
const ACCOUNT = 'GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ';
const MUXED_ACCOUNT = 'MA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAABUTGI4';
const CONTRACT = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM';
const W_ZERO = 'WAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAAADTUC';
const W_SEVEN = 'WAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAAA4ADC';
const W_MAX = 'WAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD7777777777774DOO';

const CLAIMABLE_BALANCE = 'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFMUE';
const LIQUIDITY_POOL = 'LAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABLIR';

function expectInvalidAddress(value: unknown): StellarAddressError {
  try {
    parseStellarAddress(value);
  } catch (error) {
    expect(error).toBeInstanceOf(StellarAddressError);
    expect(error).toBeInstanceOf(Error);
    const addressError = error as StellarAddressError;
    expect(addressError.name).toBe('StellarAddressError');
    expect(addressError.code).toBe('INVALID_STELLAR_ADDRESS');
    return addressError;
  }
  throw new Error('Expected parseStellarAddress to reject the value');
}

describe('parseStellarAddress', () => {
  it('parses a classic account (G...) without altering it', () => {
    expect(parseStellarAddress(ACCOUNT)).toEqual({
      kind: 'account',
      address: ACCOUNT,
      baseAddress: ACCOUNT,
    });
  });

  it('parses a muxed account (M...) and exposes its base G address', () => {
    expect(parseStellarAddress(MUXED_ACCOUNT)).toEqual({
      kind: 'muxedAccount',
      address: MUXED_ACCOUNT,
      baseAddress: ACCOUNT,
    });
  });

  it('parses a contract address (C...) without altering it', () => {
    expect(parseStellarAddress(CONTRACT)).toEqual({
      kind: 'contract',
      address: CONTRACT,
      baseAddress: CONTRACT,
    });
  });

  it.each([
    ['zero', W_ZERO, '0'],
    ['seven', W_SEVEN, '7'],
    ['uint64 max', W_MAX, '18446744073709551615'],
  ])('parses a CAP-84 muxed contract (W...) with %s id', (_label, input, expectedId) => {
    const parsed = parseStellarAddress(input);

    expect(parsed).toEqual({
      kind: 'muxedContract',
      address: input,
      baseAddress: CONTRACT,
      muxedId: expectedId,
    });
    if (parsed.kind !== 'muxedContract') {
      throw new Error('Expected a muxedContract parse result');
    }
    expect(typeof parsed.muxedId).toBe('string');
  });

  it('preserves the exact uint64 maximum rather than rounding it', () => {
    const parsed = parseStellarAddress(W_MAX);

    if (parsed.kind !== 'muxedContract') {
      throw new Error('Expected a muxedContract parse result');
    }
    expect(parsed.muxedId).toBe('18446744073709551615');
  });

  it('rejects malformed or forged checksums', () => {
    const lastCharacter = W_SEVEN.at(-1);
    const forged = `${W_SEVEN.slice(0, -1)}${lastCharacter === 'D' ? 'C' : 'D'}`;

    expectInvalidAddress(forged);
    expectInvalidAddress(`${CONTRACT.slice(0, -1)}${CONTRACT.at(-1) === 'M' ? 'N' : 'M'}`);
  });

  it.each([
    ['empty string', ''],
    ['arbitrary text', 'not-an-address'],
    ['prefix-only C address', 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'],
    ['hex string', '0x1234'],
    ['claimable balance strkey', CLAIMABLE_BALANCE],
    ['liquidity pool strkey', LIQUIDITY_POOL],
  ])('rejects %s', (_label, input) => {
    expectInvalidAddress(input);
  });

  it.each([
    ['number', 7],
    ['bigint', 7n],
    ['null', null],
    ['undefined', undefined],
    ['object', { address: CONTRACT }],
    ['array', [CONTRACT]],
  ])('rejects non-string input: %s', (_label, input) => {
    expectInvalidAddress(input);
  });

  it('does not echo rejected input in the error message', () => {
    const error = expectInvalidAddress('SECRET-USER-INPUT');

    expect(error.message).not.toContain('SECRET-USER-INPUT');
  });
});
