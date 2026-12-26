import type { AssetDisplayConfig } from '../config/env';

export interface ReplayedInvoice {
  readonly reference: string;
  readonly customer: string;
  readonly address: string;
  readonly amountMinor: string;
  readonly paidMinor: string;
  readonly txHash: string;
}

interface ReplayedExit {
  readonly amountMinor: string;
  readonly txHash: string;
}

/**
 * Four payments that reached the public testnet treasury in one ledger, for the
 * landing page. They were its first, so their sum was its whole balance.
 * All of it left within two minutes, except for the reserve that the contract kept.
 * `replay.test.ts` compares this with the records of the demo seed.
 */
export const REPLAY = {
  ledger: 6_397_439,
  closedAt: '2026-12-23T07:27:33Z',
  asset: { code: 'XLM', decimals: 7 } satisfies AssetDisplayConfig,
  invoices: [
    {
      reference: 'INV-2101',
      customer: 'Halcyon Freight',
      address: 'WBF2S5NQKKEKJJ2PO64PWBHQ6HKIFEADJFN7FDALO57KJCJPSIAHZPGYT23Z5A6VGDTQ4',
      amountMinor: '1200000000',
      paidMinor: '1200000000',
      txHash: 'dcb7b33c73891fa5c84fb0d906ed7b862145a5283d063a66ba7c070a9673c0b6',
    },
    {
      reference: 'INV-2102',
      customer: 'Tern & Ash Studio',
      address: 'WBF2S5NQKKEKJJ2PO64PWBHQ6HKIFEADJFN7FDALO57KJCJPSIAHYN6VX5LBZM2Q6DROM',
      amountMinor: '485000000',
      paidMinor: '600000000',
      txHash: '5707e5d83a9f98986593c4e0485c07125325168636cf776d9e199e89e7df7f0f',
    },
    {
      reference: 'INV-2103',
      customer: 'Pavel Orlov',
      address: 'WBF2S5NQKKEKJJ2PO64PWBHQ6HKIFEADJFN7FDALO57KJCJPSIAHZCQRYZZORQH45WXX6',
      amountMinor: '3000000000',
      paidMinor: '900000000',
      txHash: 'f98f1d8a9601cc674f63687ace3a1f399d73e0f8b04f96cea2bea5f216e5ef4d',
    },
    {
      reference: 'INV-2104',
      customer: 'Zoë & Fils, Œuvres d’Art',
      address: 'WBF2S5NQKKEKJJ2PO64PWBHQ6HKIFEADJFN7FDALO57KJCJPSIAHYUB5OXYPSUN37BQUG',
      amountMinor: '752500000',
      paidMinor: '752500000',
      txHash: '9c9fa295628a31dada3d496cebc65e12d329372b8189c16118f1c98d8b06b4a3',
    },
  ],
  /** Went back to the account that had overpaid INV-2102. */
  refund: {
    amountMinor: '115000000',
    txHash: '4394ed5389d2460bd1a308eab665f58d1f615358bfe9f7fa7988b0c0701c2fc2',
  },
  /** Went to the payout address. */
  settlement: {
    amountMinor: '3287500000',
    txHash: '7af312c37064f3d4b18a2c2e4e0ac6a42c9cbeb742644eb63f82e00688755bea',
  },
  reserveMinor: '50000000',
} as const satisfies {
  readonly ledger: number;
  readonly closedAt: string;
  readonly asset: AssetDisplayConfig;
  readonly invoices: readonly ReplayedInvoice[];
  readonly refund: ReplayedExit;
  readonly settlement: ReplayedExit;
  readonly reserveMinor: string;
};

/** A hundredth of an XLM. The landing page draws each payment as this many grains. */
const GRAIN_MINOR = 100_000n;
const grainsIn = (minor: string) => Number(BigInt(minor) / GRAIN_MINOR);

export const GRAIN_COUNTS: readonly number[] = REPLAY.invoices.map(({ paidMinor }) =>
  grainsIn(paidMinor),
);
export const GRAIN_EXITS = {
  settled: grainsIn(REPLAY.settlement.amountMinor),
  refunded: grainsIn(REPLAY.refund.amountMinor),
  kept: grainsIn(REPLAY.reserveMinor),
  refundedInvoice: REPLAY.invoices.findIndex(({ reference }) => reference === 'INV-2102'),
};

/** The contract's part is the same in every address. The rest is the invoice's own. */
const OWN_LENGTH = 17;
export const SHARED_ADDRESS = REPLAY.invoices[0].address.slice(0, -OWN_LENGTH);
export const OWN_ADDRESSES: readonly string[] = REPLAY.invoices.map(({ address }) =>
  address.slice(-OWN_LENGTH),
);
