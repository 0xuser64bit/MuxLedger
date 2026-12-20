import { DomainError } from './uint64.js';

const I128_MAX_DECIMAL = '170141183460469231731687303715884105727';
const CANONICAL_POSITIVE_DECIMAL = /^[1-9][0-9]*$/;
const CANONICAL_NON_NEGATIVE_DECIMAL = /^(0|[1-9][0-9]*)$/;

/**
 * A positive signed 128-bit integer amount in an asset's integer base units,
 * represented as a canonical decimal string. Amounts are never represented with
 * JavaScript floating-point numbers or `number` arithmetic.
 */
export type I128Amount = string & { readonly __brand: 'I128Amount' };

export type InvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'overpaid';

export interface InvoiceBalance {
  readonly paidAmountMinor: string;
  readonly outstandingAmountMinor: string;
  readonly status: InvoiceStatus;
}

/**
 * Parses a canonical positive signed 128-bit integer string in
 * `1..170141183460469231731687303715884105727`. Rejected input is never echoed
 * in the error message.
 */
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

/**
 * Formats a non-negative `bigint` as a canonical decimal string without a
 * JavaScript `number` conversion. Used for exact aggregated totals, which may
 * exceed i128 even when individual amounts do not.
 */
export function formatNonNegativeInteger(value: unknown): string {
  if (typeof value !== 'bigint') {
    throw new DomainError('INVALID_I128', 'aggregate amount must be a bigint');
  }

  if (value < 0n) {
    throw new DomainError('INVALID_I128', 'aggregate amount must be non-negative');
  }

  return value.toString(10);
}

/**
 * Derives an invoice's paid total, outstanding amount, and status from its
 * exact expected amount and the verified amounts attributed to it. Status is
 * never stored or computed from floating-point arithmetic.
 */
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

export function calculateInvoiceBalance(
  expectedAmountMinor: unknown,
  paidAmountsMinor: readonly unknown[],
): InvoiceBalance {
  const expected = parsePositiveI128(expectedAmountMinor);
  let paid = 0n;

  for (const rawAmount of paidAmountsMinor) {
    paid += BigInt(parsePositiveI128(rawAmount));
  }

  return deriveInvoiceBalance(expected, paid);
}

/**
 * Derives an invoice balance from a pre-aggregated non-negative paid total.
 * The paid total may exceed i128 when several payments are summed, matching
 * the aggregate semantics of `calculateInvoiceBalance`.
 */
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

export const I128_MAX: I128Amount = parsePositiveI128(I128_MAX_DECIMAL);
