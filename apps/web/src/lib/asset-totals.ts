import type { AssetBook } from '../config/env';
import { formatAmount, sumDecimalStrings } from './amount';

type InAsset<Field extends string> = { readonly assetContractId: string } & Readonly<
  Record<Field, string>
>;

/**
 * Writes a total in several assets as one text for each. Amounts in different
 * assets are never added up. Assets with nothing are left out, unless all are.
 */
export function formatTotals<Field extends string>(
  byAsset: readonly InAsset<Field>[],
  field: Field,
  assets: AssetBook,
): readonly string[] {
  const nonZero = byAsset.filter((amounts) => amounts[field] !== '0');
  if (nonZero.length === 0) {
    return [formatAmount('0', assets.main)];
  }
  return nonZero.map((amounts) => formatAmount(amounts[field], assets.of(amounts.assetContractId)));
}

/** Adds payments up, each asset for itself, in the order the assets first appear. */
export function sumByAsset(
  payments: readonly InAsset<'amountMinor'>[],
): readonly InAsset<'amountMinor'>[] {
  return [...new Set(payments.map(({ assetContractId }) => assetContractId))].map(
    (assetContractId) => ({
      assetContractId,
      amountMinor: sumDecimalStrings(
        payments
          .filter((payment) => payment.assetContractId === assetContractId)
          .map(({ amountMinor }) => amountMinor),
      ),
    }),
  );
}
