import { scValToNative } from '@stellar/stellar-sdk';
import type { ScVal } from '@stellar/stellar-sdk/xdr';

/** Who controls the treasury and where its money goes, as the contract stores it. */
export interface TreasuryTerms {
  readonly admin: string;
  readonly settlementAddress: string;
  /** Base units of the asset that `settle` leaves behind. */
  readonly reserveMinor: string;
}

/**
 * Reads the terms from a treasury's contract instance. Returns `null` for any
 * other contract: terms are shown to people, and nothing is computed from them,
 * so an unknown layout is not a reason to stop reading payments.
 */
export function decodeTreasuryTerms(
  instance: ScVal,
  assetContractId: string,
): TreasuryTerms | null {
  if (instance.type !== 'scvContractInstance') {
    return null;
  }

  const stored = new Map<string, unknown>();
  try {
    for (const { key, val } of instance.instance.storage ?? []) {
      const path = scValToNative(key) as unknown;
      if (Array.isArray(path)) {
        stored.set(path.join('/'), scValToNative(val));
      }
    }
  } catch {
    return null;
  }

  const admin = stored.get('Admin');
  const settlementAddress = stored.get('SettlementAddress');
  const reserve = stored.get(`Reserve/${assetContractId}`) ?? 0n;
  if (
    typeof admin !== 'string' ||
    typeof settlementAddress !== 'string' ||
    typeof reserve !== 'bigint' ||
    reserve < 0n
  ) {
    return null;
  }
  return { admin, settlementAddress, reserveMinor: reserve.toString() };
}
