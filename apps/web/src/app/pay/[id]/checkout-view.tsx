'use client';

import { useEffect, useRef, useState } from 'react';

import { MuxedAddress } from '../../../components/address';
import { CopyButton } from '../../../components/copy-button';
import { AlertIcon, CheckIcon, ExternalLinkIcon } from '../../../components/icons';
import { ui } from '../../../components/ui';
import type { AssetDisplayConfig } from '../../../config/env';
import { formatAmount, groupDecimalString, subtractDecimalStrings } from '../../../lib/amount';
import type { Checkout } from '../../../lib/api-client';
import { varialSigner, stellarClient, testAccountSigner } from '../../../lib/client/testnet';
import { stellarExpertTxUrl } from '../../../lib/console';
import styles from './checkout.module.css';

type Method = 'test' | 'varial';

type Progress =
  | { readonly step: 'idle' }
  | { readonly step: 'preparing' | 'paying'; readonly method: Method }
  | { readonly step: 'sent'; readonly hash: string }
  | { readonly step: 'failed'; readonly message: string };

const HEADLINES: Readonly<Record<Checkout['status'], string>> = {
  unpaid: 'to pay',
  partial: 'still to pay',
  paid: 'paid in full',
  overpaid: 'paid, and more than was due',
};

/** Fraction of the invoice that has arrived, from 0 to 1. Display only. */
function filled({ paidAmountMinor, amountMinor }: Checkout): number {
  const parts = 10_000n;
  const share = (BigInt(paidAmountMinor) * parts) / BigInt(amountMinor);
  return Number(share > parts ? parts : share) / Number(parts);
}

function amountChoices(outstanding: string, decimals: number) {
  const due = BigInt(outstanding);
  const unit = 10n ** BigInt(decimals);
  const choices = [{ label: 'What is due', amountMinor: outstanding }];
  if (due > 1n) {
    choices.push({ label: 'Half of it', amountMinor: (due / 2n).toString() });
  }
  choices.push({ label: 'Too much', amountMinor: (due + 5n * unit).toString() });
  return choices;
}

export function CheckoutView({
  initial,
  asset,
  qrSvg,
  consoleHref,
}: {
  readonly initial: Checkout;
  readonly asset: AssetDisplayConfig | null;
  readonly qrSvg: string;
  readonly consoleHref: string | null;
}) {
  const [checkout, setCheckout] = useState(initial);
  const [progress, setProgress] = useState<Progress>({ step: 'idle' });
  const [choice, setChoice] = useState(0);
  const receiptRef = useRef<HTMLHeadingElement>(null);

  const settled = checkout.status === 'paid' || checkout.status === 'overpaid';
  const awaiting =
    progress.step === 'sent' &&
    !checkout.payments.some((payment) => payment.txHash === progress.hash);
  const busy = progress.step === 'preparing' || progress.step === 'paying' || awaiting;
  const pollMs = awaiting ? 1000 : settled ? null : 3000;

  useEffect(() => {
    if (pollMs === null) {
      return;
    }
    let active = true;
    const timer = setInterval(() => {
      if (document.hidden) {
        return;
      }
      void fetch(`/api/checkout/${initial.id}`, { cache: 'no-store' })
        .then((response) => (response.ok ? (response.json() as Promise<Checkout>) : null))
        .then((next) => {
          if (active && next) {
            setCheckout(next);
          }
        })
        // A missed poll is harmless: the next one catches up.
        .catch(() => undefined);
    }, pollMs);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [initial.id, pollMs]);

  // The pay buttons disappear once paid, so move keyboard focus to the receipt.
  const wasSettled = useRef(settled);
  useEffect(() => {
    if (settled && !wasSettled.current) {
      receiptRef.current?.focus({ preventScroll: true });
    }
    wasSettled.current = settled;
  }, [settled]);

  const choices = amountChoices(checkout.outstandingAmountMinor, asset?.decimals ?? 0);
  const selected = choices[choice] ?? choices[0];

  async function pay(method: Method) {
    if (busy || !selected) {
      return;
    }
    setProgress({ step: 'preparing', method });
    try {
      const signer = await (method === 'test' ? testAccountSigner() : varialSigner());
      setProgress({ step: 'paying', method });
      const { hash } = await (
        await stellarClient()
      ).transfer(signer, {
        assetContractId: checkout.assetContractId,
        to: checkout.address,
        amountMinor: selected.amountMinor,
      });
      setChoice(0);
      setProgress({ step: 'sent', hash });
    } catch (error) {
      setProgress({
        step: 'failed',
        message: error instanceof Error ? error.message : 'The payment did not go through.',
      });
    }
  }

  const status =
    progress.step === 'preparing'
      ? progress.method === 'test'
        ? 'Creating a test account and filling it with free XLM'
        : 'Waiting for Varial'
      : progress.step === 'paying'
        ? progress.method === 'test'
          ? 'Sending the payment and waiting for the next ledger'
          : 'Approve the payment in Varial'
        : awaiting
          ? 'Confirmed on Stellar. Matching it to this invoice'
          : null;

  const headlineAmount =
    checkout.status === 'partial'
      ? checkout.outstandingAmountMinor
      : settled
        ? checkout.paidAmountMinor
        : checkout.amountMinor;

  return (
    <main className={styles.main}>
      <section className={styles.bill} aria-labelledby="amount">
        <div
          className={styles.fill}
          style={{ transform: `scaleX(${filled(checkout)})` }}
          aria-hidden="true"
        />
        <div className={styles.billContent}>
          <p className={styles.reference}>Invoice {checkout.reference}</p>
          <h1 id="amount" ref={receiptRef} tabIndex={-1} className={styles.amount}>
            <span className="tnum">{formatAmount(headlineAmount, asset)}</span>{' '}
            <span className={styles.headline}>{HEADLINES[checkout.status]}</span>
          </h1>
          <p className={styles.statusLine} role="status">
            {checkout.status === 'partial'
              ? `${formatAmount(checkout.paidAmountMinor, asset)} of ${formatAmount(checkout.amountMinor, asset)} has arrived.`
              : checkout.status === 'overpaid'
                ? `${formatAmount(subtractDecimalStrings(checkout.paidAmountMinor, checkout.amountMinor), asset)} more than the ${formatAmount(checkout.amountMinor, asset)} due. The treasury contract can send it back.`
                : checkout.status === 'paid'
                  ? 'Matched by its address alone. No memo and no reference to type.'
                  : 'This bar fills when the money arrives on Stellar.'}
          </p>
        </div>
      </section>

      <div className={styles.side}>
        {settled ? null : (
          <section className={styles.card} aria-labelledby="pay-title">
            <h2 id="pay-title" className={styles.cardTitle}>
              Pay now
            </h2>
            <fieldset className={styles.choices} disabled={busy}>
              <legend className={styles.choicesLegend}>Amount to send</legend>
              {choices.map(({ label, amountMinor }, index) => (
                <label key={label} className={styles.choice}>
                  <input
                    type="radio"
                    name="amount"
                    className="srOnly"
                    checked={index === choice}
                    onChange={() => setChoice(index)}
                  />
                  <span>{label}</span>
                  <span className={`${styles.choiceAmount} tnum`}>
                    {formatAmount(amountMinor, asset)}
                  </span>
                </label>
              ))}
            </fieldset>

            <div className={styles.actions}>
              <button
                type="button"
                className={`${ui.btn} ${ui.btnPrimary} ${styles.payButton}`}
                disabled={busy}
                onClick={() => void pay('test')}
              >
                Pay with a free test account
              </button>
              <button
                type="button"
                className={`${ui.btn} ${ui.btnSecondary} ${styles.payButton}`}
                disabled={busy}
                onClick={() => void pay('varial')}
              >
                Pay with Varial, formerly Freighter
              </button>
            </div>

            <div aria-live="polite">
              {status ? (
                <p className={styles.working}>
                  <span className={styles.spinner} aria-hidden="true" />
                  {status}
                </p>
              ) : progress.step === 'failed' ? (
                <p className={styles.failed}>
                  <AlertIcon size={16} />
                  <span>{progress.message}</span>
                </p>
              ) : (
                <p className={styles.hint}>
                  The test account lives in this tab and needs no wallet. Nothing here is worth real
                  money.
                </p>
              )}
            </div>
          </section>
        )}

        {checkout.payments.length > 0 ? (
          <section className={styles.card} aria-labelledby="received-title">
            <h2 id="received-title" className={styles.cardTitle}>
              Received
            </h2>
            <ul className={styles.payments}>
              {checkout.payments.map((payment) => (
                <li key={payment.txHash} className={styles.payment}>
                  <CheckIcon size={16} />
                  <span>
                    <strong className="tnum">{formatAmount(payment.amountMinor, asset)}</strong> in
                    ledger {groupDecimalString(String(payment.ledger))}
                  </span>
                  <a
                    href={stellarExpertTxUrl(payment.txHash)}
                    target="_blank"
                    rel="noreferrer noopener"
                    className={styles.txLink}
                  >
                    Transaction
                    <ExternalLinkIcon size={13} />
                    <span className="srOnly"> (opens in a new tab)</span>
                  </a>
                </li>
              ))}
            </ul>
            {consoleHref ? (
              // A full page load: /demo is a route handler that sets a cookie.
              <a
                href={consoleHref}
                className={`${ui.btn} ${settled ? ui.btnPrimary : ui.btnSecondary} ${styles.payButton}`}
              >
                See it as the business does
              </a>
            ) : null}
          </section>
        ) : null}

        {settled ? null : (
          <section className={styles.card} aria-labelledby="address-title">
            <h2 id="address-title" className={styles.cardTitle}>
              Or send to this address
            </h2>
            <div className={styles.addressRow}>
              <div
                className={styles.qr}
                role="img"
                aria-label="QR code of the payment address"
                dangerouslySetInnerHTML={{ __html: qrSvg }}
              />
              <div className={styles.addressText}>
                <p className={styles.address}>
                  <MuxedAddress value={checkout.address} />
                </p>
                <CopyButton value={checkout.address} label="Copy address" />
              </div>
            </div>
            <p className={styles.hint}>
              The bold end belongs to this invoice alone. Your wallet has to support addresses that
              start with W.
            </p>
          </section>
        )}
      </div>
    </main>
  );
}
