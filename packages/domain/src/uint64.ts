const UINT64_MAX = '18446744073709551615';
const CANONICAL_UNSIGNED_DECIMAL = /^(0|[1-9][0-9]*)$/;

/** Text, because a JavaScript number loses digits above 2^53. */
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
    value.length > UINT64_MAX.length || (value.length === UINT64_MAX.length && value > UINT64_MAX);

  if (isOutOfRange) {
    throw new DomainError('INVALID_UINT64', 'uint64 identifier is outside the 64-bit range');
  }

  return value as Uint64String;
}
