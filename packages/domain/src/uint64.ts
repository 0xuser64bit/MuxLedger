const UINT64_MAX = '18446744073709551615';
const CANONICAL_UNSIGNED_DECIMAL = /^(0|[1-9][0-9]*)$/;

/**
 * A canonical, validated unsigned 64-bit integer represented as a decimal
 * string. Keeping identifiers as strings prevents lossy JavaScript number
 * conversions and preserves exact values across JSON, SQLite, logs, and HTTP.
 */
export type Uint64String = string & { readonly __brand: 'Uint64String' };

export type DomainErrorCode = 'INVALID_I128' | 'INVALID_UINT64';

export class DomainError extends Error {
  readonly code: DomainErrorCode;

  constructor(code: DomainErrorCode, message: string) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}

/**
 * Parses and validates a canonical uint64 decimal string.
 *
 * Accepted values are `"0"` or digits without a leading zero, in the inclusive
 * range 0..18446744073709551615. Rejected input is never echoed in the error
 * message. No JavaScript `number` conversion occurs.
 */
export function parseUint64(value: unknown): Uint64String {
  if (typeof value !== 'string') {
    throw new DomainError('INVALID_UINT64', 'uint64 identifier must be a decimal string');
  }

  if (!CANONICAL_UNSIGNED_DECIMAL.test(value)) {
    throw new DomainError(
      'INVALID_UINT64',
      'uint64 identifier must be a canonical unsigned decimal integer',
    );
  }

  const isOutOfRange =
    value.length > UINT64_MAX.length ||
    (value.length === UINT64_MAX.length && value > UINT64_MAX);

  if (isOutOfRange) {
    throw new DomainError('INVALID_UINT64', 'uint64 identifier is outside the 64-bit range');
  }

  return value as Uint64String;
}
