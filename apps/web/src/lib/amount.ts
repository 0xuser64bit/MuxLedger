import type { AssetDisplayConfig } from '../config/env';

const I128_MAX = '170141183460469231731687303715884105727';
const CANONICAL_UNSIGNED = /^(0|[1-9][0-9]*)$/;
const CANONICAL_POSITIVE = /^[1-9][0-9]*$/;

/**
 * Inserts thousands separators into a canonical unsigned decimal string using
 * string slicing only — never a JavaScript number conversion.
 */
export function groupDecimalString(value: string): string {
  if (!CANONICAL_UNSIGNED.test(value)) {
    return value;
  }
  const grouped = value.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return grouped;
}

export function compareDecimalStrings(left: string, right: string): number {
  if (left.length !== right.length) {
    return left.length < right.length ? -1 : 1;
  }
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

/**
 * Sums canonical non-negative integer decimal strings with exact `bigint`
 * arithmetic. Presentation must never lose financial precision.
 */
export function sumDecimalStrings(values: readonly string[]): string {
  let total = 0n;
  for (const value of values) {
    if (!CANONICAL_UNSIGNED.test(value)) {
      continue;
    }
    total += BigInt(value);
  }
  return total.toString(10);
}

export function subtractDecimalStrings(left: string, right: string): string {
  if (!CANONICAL_UNSIGNED.test(left) || !CANONICAL_UNSIGNED.test(right)) {
    return '0';
  }
  const difference = BigInt(left) - BigInt(right);
  return difference > 0n ? difference.toString(10) : '0';
}

/** Returns an integer percentage in 0..100 for progress display only. */
export function paymentProgressPercent(paid: string, expected: string): number {
  if (!CANONICAL_UNSIGNED.test(paid) || !CANONICAL_POSITIVE.test(expected)) {
    return 0;
  }
  const expectedValue = BigInt(expected);
  const paidValue = BigInt(paid);
  if (paidValue <= 0n) {
    return 0;
  }
  if (paidValue >= expectedValue) {
    return 100;
  }
  const percent = (paidValue * 100n) / expectedValue;
  return Number(percent);
}

/** The same for people: a first cent on a large invoice is not "0%". */
export function paymentProgressLabel(paid: string, expected: string): string {
  const percent = paymentProgressPercent(paid, expected);
  return percent === 0 && compareDecimalStrings(paid, '0') > 0 ? '<1%' : `${percent}%`;
}

/**
 * Formats a canonical base-unit amount with the configured asset's decimals.
 * Zeros after the second decimal place are dropped; other digits never are.
 * Without asset metadata it renders exact grouped base units. No floating
 * point is involved at any point.
 */
export function formatAmount(
  amountMinor: string,
  asset: AssetDisplayConfig | null,
  options: { readonly includeCode?: boolean } = {},
): string {
  if (!CANONICAL_UNSIGNED.test(amountMinor)) {
    return amountMinor;
  }
  const includeCode = options.includeCode ?? true;

  if (asset === null || asset.decimals === 0) {
    const grouped = groupDecimalString(amountMinor);
    if (asset === null) {
      return includeCode ? `${grouped} base units` : grouped;
    }
    return includeCode ? `${grouped} ${asset.code}` : grouped;
  }

  const padded = amountMinor.padStart(asset.decimals + 1, '0');
  const whole = padded.slice(0, padded.length - asset.decimals);
  const fraction = padded.slice(-asset.decimals).replace(/0+$/, '').padEnd(2, '0');
  const formatted = `${groupDecimalString(whole)}.${fraction}`;
  return includeCode ? `${formatted} ${asset.code}` : formatted;
}

/** For files that other software reads: `1234.5`, no separators, no code. */
export function formatPlainAmount(amountMinor: string, asset: AssetDisplayConfig | null): string {
  const decimals = asset?.decimals ?? 0;
  if (decimals === 0) {
    return amountMinor;
  }
  const padded = amountMinor.padStart(decimals + 1, '0');
  const fraction = padded.slice(-decimals).replace(/0+$/, '');
  const whole = padded.slice(0, -decimals);
  return fraction === '' ? whole : `${whole}.${fraction}`;
}

export type ParseAmountResult =
  | { readonly ok: true; readonly amountMinor: string }
  | { readonly ok: false; readonly reason: 'format' | 'comma' | 'zero' | 'overflow' };

/** "1,5" is one and a half in half of the world and a typo in the other. */
export const COMMA_MESSAGE = 'Write the amount without commas, like 1250.50.';

/**
 * Converts an operator-entered decimal amount (for example `12.5`) into the
 * exact canonical base-unit decimal string. Pure string arithmetic; accepts
 * canonical positive values only and bounds the result to signed i128.
 */
export function parseAmountToMinor(rawValue: string, decimals: number): ParseAmountResult {
  const value = rawValue.trim();
  if (value.length === 0 || value.length > 64) {
    return { ok: false, reason: 'format' };
  }
  if (decimals > 0 && /^\d[\d.,]*$/.test(value) && value.includes(',')) {
    return { ok: false, reason: 'comma' };
  }

  if (decimals === 0) {
    if (!CANONICAL_POSITIVE.test(value)) {
      return { ok: false, reason: value === '0' ? 'zero' : 'format' };
    }
    if (compareDecimalStrings(value, I128_MAX) > 0) {
      return { ok: false, reason: 'overflow' };
    }
    return { ok: true, amountMinor: value };
  }

  const pattern = new RegExp(`^(0|[1-9][0-9]*)(\\.([0-9]{1,${decimals}}))?$`);
  const match = pattern.exec(value);
  if (!match) {
    return { ok: false, reason: 'format' };
  }

  const whole = match[1] as string;
  const fraction = (match[3] ?? '').padEnd(decimals, '0');
  const combined = `${whole}${fraction}`.replace(/^0+/, '');
  if (combined.length === 0) {
    return { ok: false, reason: 'zero' };
  }
  if (compareDecimalStrings(combined, I128_MAX) > 0) {
    return { ok: false, reason: 'overflow' };
  }
  return { ok: true, amountMinor: combined };
}

export function truncateMiddle(value: string, head = 8, tail = 6): string {
  if (value.length <= head + tail + 1) {
    return value;
  }
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'UTC',
});

const DATE_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

function parseDate(value: string): Date | null {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTime(value: string): string {
  const date = parseDate(value);
  if (!date) {
    return 'Unknown time';
  }
  return `${DATE_TIME_FORMATTER.format(date)} UTC`;
}

export function formatDate(value: string): string {
  const date = parseDate(value);
  if (!date) {
    return 'Unknown date';
  }
  return DATE_FORMATTER.format(date);
}

export function formatRelativeTime(value: string, nowMs: number = Date.now()): string {
  const date = parseDate(value);
  if (!date) {
    return 'unknown';
  }
  const deltaSeconds = Math.floor((nowMs - date.getTime()) / 1000);
  if (deltaSeconds < 60) {
    return 'just now';
  }
  const minutes = Math.floor(deltaSeconds / 60);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
