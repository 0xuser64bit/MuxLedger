import { DomainError } from './uint64.js';

const I128_MAX_DECIMAL = '170141183460469231731687303715884105727';
const CANONICAL_POSITIVE_DECIMAL = /^[1-9][0-9]*$/;
const CANONICAL_NON_NEGATIVE_DECIMAL = /^(0|[1-9][0-9]*)$/;

/** Base units as text, within i128. Never a JavaScript number. */
export type I128Amount = string & { readonly __brand: 'I128Amount' };

export type InvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'overpaid';

export interface InvoiceBalance {
  readonly paidAmountMinor: string;
  readonly outstandingAmountMinor: string;
  readonly status: InvoiceStatus;
}

export function parsePositiveI128(value: unknown): I128Amount {
  if (typeof value !== 'string') {
    throw new DomainError('INVALID_I128', 'amount must be a decimal string');
  }

  if (!CANONICAL_POSITIVE_DECIMAL.test(value)) {
    throw new DomainError('INVALID_I128', 'amount must be a canonical positive decimal integer');
  }

  const isOutOfRange =
    value.length > I128_MAX_DECIMAL.length ||
    (value.length === I128_MAX_DECIMAL.length && value > I128_MAX_DECIMAL);

  if (isOutOfRange) {
    throw new DomainError('INVALID_I128', 'amount is outside the signed 128-bit range');
  }

  return value as I128Amount;
}

/** For totals, which may exceed i128. */
export function formatNonNegativeInteger(value: unknown): string {
  if (typeof value !== 'bigint') {
    throw new DomainError('INVALID_I128', 'aggregate amount must be a bigint');
  }

  if (value < 0n) {
    throw new DomainError('INVALID_I128', 'aggregate amount must be non-negative');
  }

  return value.toString(10);
}

function deriveInvoiceBalance(expected: I128Amount, paid: bigint): InvoiceBalance {
  const expectedValue = BigInt(expected);
  const outstanding = paid >= expectedValue ? 0n : expectedValue - paid;

  let status: InvoiceStatus;
  if (paid === 0n) {
    status = 'unpaid';
  } else if (paid < expectedValue) {
    status = 'partial';
  } else if (paid === expectedValue) {
    status = 'paid';
  } else {
    status = 'overpaid';
  }

  return {
    paidAmountMinor: formatNonNegativeInteger(paid),
    outstandingAmountMinor: formatNonNegativeInteger(outstanding),
    status,
  };
}

export function calculateInvoiceBalanceFromPaidTotal(
  expectedAmountMinor: unknown,
  paidAmountMinor: unknown,
): InvoiceBalance {
  const expected = parsePositiveI128(expectedAmountMinor);
  if (
    typeof paidAmountMinor !== 'string' ||
    !CANONICAL_NON_NEGATIVE_DECIMAL.test(paidAmountMinor)
  ) {
    throw new DomainError('INVALID_I128', 'paid total must be a canonical non-negative decimal');
  }
  return deriveInvoiceBalance(expected, BigInt(paidAmountMinor));
}
