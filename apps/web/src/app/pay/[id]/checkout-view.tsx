'use client';

import type { Signer, StellarClient } from '@muxledger/stellar/client';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { MuxedAddress } from '../../../components/address';
import { BrandLoader } from '../../../components/brand';
import { CopyButton } from '../../../components/copy-button';
import { ExplorerLink } from '../../../components/explorer-link';
import { AlertIcon, CheckIcon } from '../../../components/icons';
import ui from '../../../components/ui.module.css';
import type { AssetDisplayConfig } from '../../../config/env';
import { formatAmount, groupDecimalString, subtractDecimalStrings } from '../../../lib/amount';
import type { Checkout } from '../../../lib/api-client';
import {
  describeFailure,
  varialSigner,
  stellarClient,
  withTestAccount,
} from '../../../lib/client/testnet';
import { useCheckout } from '../../../lib/client/use-checkout';
import { useDelayed } from '../../../lib/client/use-delayed';
import { stellarExpertTxUrl } from '../../../lib/console';
import styles from './checkout.module.css';

type Method = 'test' | 'varial';

type Progress =
  | { readonly step: 'idle' }
  | { readonly step: 'preparing' | 'paying'; readonly method: Method }
  | { readonly step: 'sent'; readonly hash: string }
  | { readonly step: 'failed'; readonly message: string; readonly hash: string | null };

const SLOW_MATCH_MS = 30_000;

/** Testnet XLM. The faucet hands out nothing else, so a test account can only pay in it. */
const XLM_CONTRACT_ID = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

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
  qrCode,
  consoleHref,
}: {
  readonly initial: Checkout;
  readonly asset: AssetDisplayConfig | null;
  readonly qrCode: ReactNode;
  readonly consoleHref: string | null;
}) {
  const [progress, setProgress] = useState<Progress>({ step: 'idle' });
  const [choice, setChoice] = useState(0);
  const receiptRef = useRef<HTMLHeadingElement>(null);

  // An unconfirmed payment is watched for too, but only a confirmed one blocks paying.
  const hash = progress.step === 'sent' || progress.step === 'failed' ? progress.hash : null;
  const { checkout, awaiting, offline } = useCheckout(initial, hash);
  const settled = checkout.status === 'paid' || checkout.status === 'overpaid';
  const matching = progress.step === 'sent' && awaiting;
  const slow = useDelayed(matching, SLOW_MATCH_MS);
  const failure =
    progress.step === 'failed' && (progress.hash === null || awaiting) ? progress : null;
  const testAccountCanPay = checkout.assetContractId === XLM_CONTRACT_ID;
  const busy = progress.step === 'preparing' || progress.step === 'paying' || matching;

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
    const send = (signer: Signer, client: StellarClient) => {
      setProgress({ step: 'paying', method });
      return client.transfer(signer, {
        assetContractId: checkout.assetContractId,
        to: checkout.address,
        amountMinor: selected.amountMinor,
      });
    };
    try {
      const { hash } = await (method === 'test'
        ? withTestAccount(send)
        : send(await varialSigner(), await stellarClient()));
      setChoice(0);
      setProgress({ step: 'sent', hash });
    } catch (error) {
      const { message, unconfirmedHash } = describeFailure(error);
      setProgress({ step: 'failed', message, hash: unconfirmedHash });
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
        : matching
          ? slow
            ? 'Confirmed on Stellar, but not matched yet. It will appear here by itself, so do not pay again'
            : 'Confirmed on Stellar. Matching it to this invoice'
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
            {offline && !settled
              ? 'Reconnecting. New payments will show here once this page is back online.'
              : checkout.status === 'partial'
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
              {testAccountCanPay ? (
                <button
                  type="button"
                  className={`${ui.btn} ${ui.btnPrimary} ${styles.payButton}`}
                  aria-disabled={busy}
                  onClick={() => void pay('test')}
                >
                  Pay with a free test account
                </button>
              ) : null}
              <button
                type="button"
                className={`${ui.btn} ${testAccountCanPay ? ui.btnSecondary : ui.btnPrimary} ${styles.payButton}`}
                aria-disabled={busy}
                onClick={() => void pay('varial')}
              >
                Pay with Varial, formerly Freighter
              </button>
            </div>

            <div aria-live="polite" className={styles.outcome}>
              <p className={`${styles.hint} ${status || failure ? styles.hintHidden : ''}`}>
                {testAccountCanPay
                  ? 'The test account lives in this tab and needs no wallet. '
                  : null}
                Nothing here is worth real money.
              </p>
              {status ? (
                <p className={styles.working}>
                  <BrandLoader size={18} label={null} className={styles.loadingMark} />
                  {status}
                </p>
              ) : failure ? (
                <p className={styles.failed}>
                  <AlertIcon size={16} />
                  <span>
                    {failure.message}
                    {failure.hash ? (
                      <>
                        {' '}
                        <a
                          href={stellarExpertTxUrl(failure.hash)}
                          target="_blank"
                          rel="noreferrer noopener"
                          className={styles.failedLink}
                        >
                          Check it before you pay again
                          <span className="srOnly"> (opens in a new tab)</span>
                        </a>
                      </>
                    ) : null}
                  </span>
                </p>
              ) : null}
            </div>
          </section>
        )}

        {checkout.payments.length > 0 ? (
          <section className={styles.card} aria-labelledby="received-title">
            <h2 id="received-title" className={styles.cardTitle}>
              Received
            </h2>
            <ul className={styles.payments}>
              {checkout.payments.map((payment, index) => (
                // One transaction can pay the same address twice.
                <li key={`${payment.txHash}-${index}`} className={styles.payment}>
                  <CheckIcon size={16} />
                  <span>
                    <strong className="tnum">{formatAmount(payment.amountMinor, asset)}</strong> in
                    ledger {groupDecimalString(String(payment.ledger))}
                    {payment.refundedAmountMinor === null ? null : (
                      <span className={styles.refunded}>
                        {formatAmount(payment.refundedAmountMinor, asset)} refunded
                      </span>
                    )}
                  </span>
                  <ExplorerLink href={stellarExpertTxUrl(payment.txHash)}>Transaction</ExplorerLink>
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
              <div className={styles.qr}>{qrCode}</div>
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
