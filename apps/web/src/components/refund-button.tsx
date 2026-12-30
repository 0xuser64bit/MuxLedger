'use client';

import { useId, useRef, useState, type FormEvent } from 'react';

import type { AssetDisplayConfig } from '../config/env';
import {
  COMMA_MESSAGE,
  compareDecimalStrings,
  formatAmount,
  parseAmountToMinor,
} from '../lib/amount';
import { describeFailure, varialSigner, stellarClient } from '../lib/client/testnet';
import { useRefreshWhile } from '../lib/client/use-refresh-while';
import { ButtonLabel } from './button-label';
import { AlertIcon } from './icons';
import styles from './refund-button.module.css';
import ui from './ui.module.css';

/** Refunds one payment. The contract requires the admin's own signature. */
export function RefundButton({
  payment,
  suggestedMinor,
  treasuryId,
  fromAnotherChain,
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
  /** Our receiver contract handed the payment over, so its sender is not the payer. */
  readonly fromAnotherChain: boolean;
  readonly asset: AssetDisplayConfig | null;
}) {
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<'idle' | 'working' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const decimals = asset?.decimals ?? 0;

  // The refund shows up once ingestion reads it, and then replaces this button.
  const slow = useRefreshWhile(state === 'sent');

  function open() {
    if (state === 'sent') {
      return;
    }
    // A failure from last time says nothing about this attempt.
    if (state === 'idle') {
      setError(null);
    }
    dialogRef.current?.showModal();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state !== 'idle') {
      return;
    }
    const form = new FormData(event.currentTarget);
    const amount = parseAmountToMinor(String(form.get('amount')), decimals);
    const to = String(form.get('to')).trim();
    if (!amount.ok || compareDecimalStrings(amount.amountMinor, payment.amountMinor) > 0) {
      setError(
        !amount.ok && amount.reason === 'comma'
          ? COMMA_MESSAGE
          : `Enter an amount up to ${formatAmount(payment.amountMinor, asset)}.`,
      );
      return;
    }
    if (!/^[GMCW][A-Z2-7]{55,}$/.test(to)) {
      setError('Enter a full Stellar address to send the refund to.');
      return;
    }
    if (fromAnotherChain && to === payment.fromAddress) {
      setError('That is the contract that handed the payment over. Ask the payer for an address.');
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
      const { message, unconfirmedHash } = describeFailure(caught);
      // Refunding twice is impossible: the contract remembers each payment.
      setError(unconfirmedHash ? `${message} Check this payment again in a minute.` : message);
      // It may have been closed while the wallet was asking.
      if (dialogRef.current?.open === false) {
        dialogRef.current.showModal();
      }
    }
  }

  return (
    <>
      <button
        type="button"
        className={`${ui.btn} ${ui.btnSecondary} ${ui.btnSmall}`}
        aria-disabled={state === 'sent'}
        onClick={open}
      >
        {state === 'sent'
          ? slow
            ? 'Refunded, not recorded yet'
            : 'Recording refund…'
          : state === 'working'
            ? 'Refund in progress…'
            : 'Refund'}
      </button>
      <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={`${id}-title`}>
        <form onSubmit={(event) => void submit(event)} className={ui.formGrid} noValidate>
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
              defaultValue={fromAnotherChain ? '' : payment.fromAddress}
              required
            />
            <p className={ui.fieldHint}>
              {fromAnotherChain
                ? 'This was paid from another chain. Refunds stay on Stellar, so ask the payer for a Stellar address that accepts this asset.'
                : 'This is who paid. If they paid from an exchange, ask them for an address first.'}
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
              aria-disabled={state === 'working'}
            >
              <ButtonLabel pending={state === 'working'} pendingText="Waiting for Varial…">
                Sign the refund
              </ButtonLabel>
            </button>
            <button
              type="button"
              className={`${ui.btn} ${ui.btnGhost}`}
              onClick={() => dialogRef.current?.close()}
            >
              {state === 'working' ? 'Close' : 'Cancel'}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
