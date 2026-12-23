'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';

import type { AssetDisplayConfig } from '../config/env';
import { compareDecimalStrings, formatAmount, parseAmountToMinor } from '../lib/amount';
import { varialSigner, stellarClient } from '../lib/client/testnet';
import { AlertIcon } from './icons';
import styles from './refund-button.module.css';
import { ui } from './ui';

const REFRESH_MS = 2000;

/** Refunds one payment. The contract requires the admin's own signature. */
export function RefundButton({
  payment,
  suggestedMinor,
  treasuryId,
  asset,
}: {
  readonly payment: {
    readonly paymentRef: string;
    readonly fromAddress: string;
    readonly amountMinor: string;
    readonly assetContractId: string;
  };
  readonly suggestedMinor: string;
  readonly treasuryId: string;
  readonly asset: AssetDisplayConfig | null;
}) {
  const router = useRouter();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<'idle' | 'working' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const decimals = asset?.decimals ?? 0;

  // The refund shows up once ingestion reads it, and then replaces this button.
  useEffect(() => {
    if (state !== 'sent') {
      return;
    }
    const timer = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [state, router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = parseAmountToMinor(String(form.get('amount')), decimals);
    const to = String(form.get('to')).trim();
    if (!amount.ok || compareDecimalStrings(amount.amountMinor, payment.amountMinor) > 0) {
      setError(`Enter an amount up to ${formatAmount(payment.amountMinor, asset)}.`);
      return;
    }
    setError(null);
    setState('working');
    try {
      const [client, signer] = await Promise.all([stellarClient(), varialSigner()]);
      await client.refund(signer, {
        treasuryId,
        assetContractId: payment.assetContractId,
        to,
        amountMinor: amount.amountMinor,
        paymentRef: payment.paymentRef,
      });
      setState('sent');
      dialogRef.current?.close();
    } catch (caught) {
      setState('idle');
      setError(caught instanceof Error ? caught.message : 'The refund did not go through.');
    }
  }

  return (
    <>
      <button
        type="button"
        className={`${ui.btn} ${ui.btnSecondary} ${ui.btnSmall}`}
        disabled={state !== 'idle'}
        onClick={() => dialogRef.current?.showModal()}
      >
        {state === 'sent' ? 'Recording refund…' : 'Refund'}
      </button>
      <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={`${id}-title`}>
        <form onSubmit={(event) => void submit(event)} className={ui.formGrid}>
          <h2 id={`${id}-title`} className={ui.panelTitle}>
            Refund this payment
          </h2>
          <p className={styles.note}>
            You sign with the treasury&apos;s admin account in Varial. A payment can be refunded
            once, in full or in part.
          </p>
          <div className={ui.field}>
            <label htmlFor={`${id}-amount`} className={ui.fieldLabel}>
              Amount{asset ? ` (${asset.code})` : ''}
            </label>
            <input
              id={`${id}-amount`}
              name="amount"
              className={ui.input}
              inputMode="decimal"
              autoComplete="off"
              defaultValue={formatAmount(suggestedMinor, asset, { includeCode: false }).replaceAll(
                ',',
                '',
              )}
              required
            />
          </div>
          <div className={ui.field}>
            <label htmlFor={`${id}-to`} className={ui.fieldLabel}>
              Send to
            </label>
            <input
              id={`${id}-to`}
              name="to"
              className={`${ui.input} mono`}
              autoComplete="off"
              spellCheck={false}
              defaultValue={payment.fromAddress}
              pattern="\s*[GMCW][A-Z2-7]{55,}\s*"
              title="A Stellar address"
              required
            />
            <p className={ui.fieldHint}>
              This is who paid. If they paid from an exchange, ask them for an address first.
            </p>
          </div>
          {error ? (
            <p className={ui.formError} role="alert">
              <AlertIcon size={16} />
              <span>{error}</span>
            </p>
          ) : null}
          <div className={ui.formActions}>
            <button
              type="submit"
              className={`${ui.btn} ${ui.btnPrimary}`}
              disabled={state === 'working'}
            >
              {state === 'working' ? 'Waiting for Varial…' : 'Sign the refund'}
            </button>
            <button
              type="button"
              className={`${ui.btn} ${ui.btnGhost}`}
              onClick={() => dialogRef.current?.close()}
            >
              Cancel
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
