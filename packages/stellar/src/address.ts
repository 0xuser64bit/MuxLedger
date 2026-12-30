import { parseUint64, type Uint64String } from '@muxledger/domain';
import { Address, encodeMuxedContractAddress } from '@stellar/stellar-sdk';

/** Leaves out the rejected value, so it is safe to log. */
export class StellarAddressError extends Error {
  readonly code = 'INVALID_STELLAR_ADDRESS';

  constructor(message = 'Invalid Stellar address') {
    super(message);
    this.name = 'StellarAddressError';
  }
}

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

/** Makes a `W...` address from a `C...` address and a `u64` (CAP-84). */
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
