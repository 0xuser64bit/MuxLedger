import { parseUint64, type Uint64String } from '@muxledger/domain';
import { Address, encodeMuxedContractAddress, extractBaseAddress } from '@stellar/stellar-sdk';

export type StellarAddressKind = 'account' | 'contract' | 'muxedAccount' | 'muxedContract';

export type StandardStellarAddressKind = Exclude<StellarAddressKind, 'muxedContract'>;

export interface ParsedStandardStellarAddress {
  readonly kind: StandardStellarAddressKind;
  readonly address: string;
  readonly baseAddress: string;
}

export interface ParsedMuxedContractAddress {
  readonly kind: 'muxedContract';
  readonly address: string;
  readonly baseAddress: string;
  readonly muxedId: Uint64String;
}

export type ParsedStellarAddress = ParsedStandardStellarAddress | ParsedMuxedContractAddress;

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

/**
 * Returns true only for an SDK-validated contract strkey (`C...`).
 */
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
 * Validates a Stellar address with the official SDK and returns its canonical
 * form, base address, and CAP-84 muxed identifier when present.
 *
 * Only address kinds that can identify a payment destination or source are
 * accepted: accounts (`G...`), contracts (`C...`), muxed accounts (`M...`), and
 * muxed contracts (`W...`). Claimable balances and liquidity pools are rejected.
 */
export function parseStellarAddress(value: unknown): ParsedStellarAddress {
  if (typeof value !== 'string') {
    throw new StellarAddressError('Stellar address must be a string');
  }

  let parsed: Address;
  try {
    parsed = new Address(value);
  } catch {
    throw new StellarAddressError();
  }

  const kind = parsed.type;

  switch (kind) {
    case 'account':
    case 'contract':
    case 'muxedAccount': {
      const address = parsed.toString();
      return {
        kind,
        address,
        baseAddress: extractBaseAddress(address),
      };
    }
    case 'muxedContract': {
      const address = parsed.toString();
      const scAddress = parsed.toScAddress();

      if (scAddress.type !== 'scAddressTypeMuxedContract') {
        throw new StellarAddressError();
      }

      let muxedId: Uint64String;
      try {
        muxedId = parseUint64(scAddress.muxedContract.id.toString());
      } catch {
        throw new StellarAddressError('Invalid Stellar muxed contract identifier');
      }

      return {
        kind: 'muxedContract',
        address,
        baseAddress: extractBaseAddress(address),
        muxedId,
      };
    }
    default:
      throw new StellarAddressError('Unsupported Stellar address type');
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
