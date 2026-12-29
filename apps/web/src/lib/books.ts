import type { Books } from './api-client';

export interface BooksSummary {
  /** Everything the treasury has taken in, by the ledger's count. */
  readonly receivedMinor: string;
  /** Where that money is now: paid out, refunded, clawed back, or held on-chain. */
  readonly parts: readonly {
    readonly label: string;
    /** `null` while nobody has read it from the chain. */
    readonly amountMinor: string | null;
    readonly percent: number;
  }[];
  readonly headline: string;
  readonly tone: 'ok' | 'neutral' | 'danger';
}

const HEADLINES: Readonly<Record<Books['status'], Pick<BooksSummary, 'headline' | 'tone'>>> = {
  balanced: { headline: 'The books match the chain', tone: 'ok' },
  catching_up: { headline: 'Reading the latest transfer', tone: 'neutral' },
  mismatch: { headline: 'The books do not match the chain', tone: 'danger' },
  unchecked: { headline: 'Not checked against the chain yet', tone: 'neutral' },
};

const BY_URGENCY: readonly Books['status'][] = ['mismatch', 'unchecked', 'catching_up', 'balanced'];

/** The books to talk about when there are several: one bad set makes the others no better. */
export function worstBooks(books: readonly [Books, ...Books[]]): Books {
  return books.reduce((worst, one) =>
    BY_URGENCY.indexOf(one.status) < BY_URGENCY.indexOf(worst.status) ? one : worst,
  );
}

/**
 * Sets what came in against where it is now. The held amount is the balance
 * the chain reports, so the two sides are equal only if no transfer was missed.
 */
export function summarizeBooks({ status, ledger, chain }: Books): BooksSummary {
  const received = BigInt(ledger.paymentsMinor) + BigInt(ledger.untaggedDepositsMinor);
  const clawedBack = BigInt(ledger.clawedBackMinor);
  const amounts = [
    { label: 'Settled', amount: BigInt(ledger.settledMinor) },
    { label: 'Refunded', amount: BigInt(ledger.refundedMinor) },
    // Most assets do not allow this, so most books never mention it.
    ...(clawedBack === 0n ? [] : [{ label: 'Clawed back by the issuer', amount: clawedBack }]),
    { label: 'In the contract', amount: chain === null ? null : BigInt(chain.balanceMinor) },
  ];
  const accounted = amounts.reduce((total, { amount }) => total + (amount ?? 0n), 0n);
  const scale = received > accounted ? received : accounted;
  const percent = (amount: bigint) => (scale === 0n ? 0 : Number((amount * 10_000n) / scale) / 100);

  return {
    ...HEADLINES[status],
    receivedMinor: received.toString(),
    parts: amounts.map(({ label, amount }) => ({
      label,
      amountMinor: amount?.toString() ?? null,
      percent: percent(amount ?? 0n),
    })),
  };
}
