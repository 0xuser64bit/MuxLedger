import { parseUint64, type Uint64String } from '@muxledger/domain';
import { Address, encodeMuxedContractAddress } from '@stellar/stellar-sdk';

/**
 * Safe, generic failure for address parsing/formatting. The rejected input and
 * underlying SDK error are intentionally not attached, so callers can log or
 * return this error without echoing untrusted values.
 */
export class StellarAddressError extends Error {
  readonly code = 'INVALID_STELLAR_ADDRESS';

  constructor(message = 'Invalid Stellar address') {
    super(message);
    this.name = 'StellarAddressError';
  }
}

/** Returns true only for an SDK-validated contract strkey (`C...`). */
export function isContractAddress(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }

  try {
    return new Address(value).type === 'contract';
  } catch {
    return false;
  }
}

/**
 * Formats a contract address (`C...`) and a canonical `uint64` decimal string
 * into a CAP-84 muxed contract address (`W...`) using the official SDK. Invalid
 * inputs raise a safe error without echoing values or SDK messages.
 */
export function formatMuxedContractAddress(contractId: unknown, muxedId: unknown): string {
  if (!isContractAddress(contractId)) {
    throw new StellarAddressError('Invalid Stellar contract address');
  }

  let canonicalId: Uint64String;
  try {
    canonicalId = parseUint64(muxedId);
  } catch {
    throw new StellarAddressError('Invalid Stellar muxed identifier');
  }

  try {
    return encodeMuxedContractAddress(contractId, canonicalId);
  } catch {
    throw new StellarAddressError();
  }
}
