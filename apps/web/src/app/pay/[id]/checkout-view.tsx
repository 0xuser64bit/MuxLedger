'use client';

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
  burnHash,
  deliverBurn,
  payFromBase,
  pendingBurn,
  type BaseMethod,
} from '../../../lib/client/base';
import {
  buyWithTestXlm,
  canTestAccountPay,
  describeFailure,
  isCircleUsdc,
  varialSigner,
  stellarClient,
  withTestAccount,
} from '../../../lib/client/testnet';
import { useCheckout } from '../../../lib/client/use-checkout';
import { useDelayed } from '../../../lib/client/use-delayed';
import { baseScanTxUrl, stellarExpertTxUrl } from '../../../lib/console';
import styles from './checkout.module.css';

type Method = 'test' | 'varial';
type Chain = 'Stellar' | 'Base';

type Progress =
  | { readonly step: 'idle' }
  | { readonly step: 'working'; readonly status: string; readonly burn: `0x${string}` | null }
  | { readonly step: 'sent'; readonly hash: string }
  | {
      readonly step: 'failed';
      readonly message: string;
      readonly hash: string | null;
      /** Left Base and is not on Stellar yet, so it can be finished but not paid again. */
      readonly burn: `0x${string}` | null;
    };

const SLOW_MATCH_MS = 30_000;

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
  cctpReceiverId,
  burnToFinish,
  consoleHref,
}: {
  readonly initial: Checkout;
  readonly asset: AssetDisplayConfig | null;
  readonly qrCode: ReactNode;
  /** The contract that takes USDC from Base for this treasury, if there is one. */
  readonly cctpReceiverId: string | null;
  /** A transaction on Base, from the link that finishes a payment started somewhere else. */
  readonly burnToFinish: string | null;
  readonly consoleHref: string | null;
}) {
  const [progress, setProgress] = useState<Progress>({ step: 'idle' });
  const [choice, setChoice] = useState(0);
  const [chain, setChain] = useState<Chain>('Stellar');
  const receiptRef = useRef<HTMLHeadingElement>(null);

  // An unconfirmed payment is watched for too, but only a confirmed one blocks paying.
  const hash = progress.step === 'sent' || progress.step === 'failed' ? progress.hash : null;
  const { checkout, awaiting, offline } = useCheckout(initial, hash);
  const settled = checkout.status === 'paid' || checkout.status === 'overpaid';
  const matching = progress.step === 'sent' && awaiting;
  const slow = useDelayed(matching, SLOW_MATCH_MS);
  const failure =
    progress.step === 'failed' && (progress.hash === null || awaiting) ? progress : null;
  const testAccountCanPay = canTestAccountPay(checkout.assetContractId);
  const busy = progress.step === 'working' || matching;
  const baseReceiverId = isCircleUsdc(checkout.assetContractId) ? cctpReceiverId : null;

  // A payment that left Base before this page was opened still has to arrive.
  useEffect(() => {
    const burn = burnHash(burnToFinish) ?? pendingBurn.read(initial.id);
    if (baseReceiverId !== null && burn !== null) {
      setChain('Base');
      setProgress({
        step: 'failed',
        message: 'A payment to this invoice has left Base and still has to arrive on Stellar.',
        hash: null,
        burn,
      });
    }
  }, [baseReceiverId, burnToFinish, initial.id]);

  // Its delivery was sent but not confirmed in time, and here it is after all.
  const arrivedLate =
    progress.step === 'failed' && progress.burn !== null && progress.hash !== null && !awaiting;
  useEffect(() => {
    if (arrivedLate) {
      pendingBurn.forget(initial.id);
    }
  }, [arrivedLate, initial.id]);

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

  const report = (status: string) =>
    setProgress((last) => ({
      step: 'working',
      status,
      burn: last.step === 'failed' || last.step === 'working' ? last.burn : null,
    }));
  /** Set when the payer chose to pay from Base. */
  const fromBase =
    chain === 'Base' && baseReceiverId !== null
      ? { checkout, receiverId: baseReceiverId, report }
      : null;
  /** Shown on a settled invoice too: its USDC is burned, and this page is its way to arrive. */
  const unfinished = (progress.step === 'working' ? progress : failure)?.burn ?? null;

  /** Runs one payment. `send` returns its transaction on Stellar. */
  async function run(send: () => Promise<string>) {
    try {
      const sent = await send();
      setChoice(0);
      setProgress({ step: 'sent', hash: sent });
    } catch (error) {
      const burn = pendingBurn.read(checkout.id);
      const { message, unconfirmedHash } = describeFailure(
        error,
        burn ? 'The connection broke while your payment was on its way.' : undefined,
      );
      setProgress({ step: 'failed', message, hash: unconfirmedHash, burn });
    }
  }

  async function payOnStellar(method: Method, amountMinor: string): Promise<string> {
    const payment = {
      assetContractId: checkout.assetContractId,
      to: checkout.address,
      amountMinor,
    };
    if (method === 'varial') {
      report('Waiting for Varial');
      const [signer, client] = [await varialSigner(), await stellarClient()];
      report('Approve the payment in Varial');
      return (await client.transfer(signer, payment)).hash;
    }
    report('Creating a test account and filling it with free XLM');
    const { hash: sent } = await withTestAccount(async (signer, client) => {
      await buyWithTestXlm(signer, client, {
        ...payment,
        onBuying: () =>
          report(`Buying ${asset?.code ?? 'the asset'} with it on Stellar's exchange`),
      });
      report('Sending the payment and waiting for the next ledger');
      return client.transfer(signer, payment);
    });
    return sent;
  }

  function pay(method: Method | BaseMethod) {
    if (busy || !selected) {
      return;
    }
    const { amountMinor } = selected;
    void run(() =>
      fromBase === null
        ? payOnStellar(method === 'varial' ? 'varial' : 'test', amountMinor)
        : payFromBase(method === 'wallet' ? 'wallet' : 'test', { ...fromBase, amountMinor }),
    );
  }

  const status =
    progress.step === 'working'
      ? progress.status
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
        {settled && unfinished === null ? null : (
          <section className={styles.card} aria-labelledby="pay-title">
            <h2 id="pay-title" className={styles.cardTitle}>
              {settled ? 'Another payment is on its way' : 'Pay now'}
            </h2>
            {baseReceiverId === null ? null : (
              <fieldset
                className={`${styles.choices} ${styles.chains}`}
                disabled={busy || unfinished !== null}
              >
                <legend className={styles.choicesLegend}>Pay from</legend>
                {(['Stellar', 'Base'] as const).map((name) => (
                  <label key={name} className={styles.choice}>
                    <input
                      type="radio"
                      name="chain"
                      className="srOnly"
                      checked={name === chain}
                      onChange={() => {
                        setChain(name);
                        setProgress({ step: 'idle' });
                      }}
                    />
                    <span>{name}</span>
                  </label>
                ))}
              </fieldset>
            )}
            {unfinished === null ? (
              <>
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
                      onClick={() => pay('test')}
                    >
                      Pay with a free test account
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={`${ui.btn} ${testAccountCanPay ? ui.btnSecondary : ui.btnPrimary} ${styles.payButton}`}
                    aria-disabled={busy}
                    onClick={() => pay(fromBase === null ? 'varial' : 'wallet')}
                  >
                    {fromBase === null
                      ? 'Pay with Varial, formerly Freighter'
                      : 'Pay with a browser wallet'}
                  </button>
                </div>
              </>
            ) : (
              <div className={styles.actions}>
                <button
                  type="button"
                  className={`${ui.btn} ${ui.btnPrimary} ${styles.payButton}`}
                  aria-disabled={busy}
                  onClick={() => {
                    if (fromBase !== null && !busy) {
                      void run(() => deliverBurn(unfinished, fromBase));
                    }
                  }}
                >
                  Finish this payment
                </button>
                <button
                  type="button"
                  className={`${ui.btn} ${ui.btnGhost} ${styles.payButton}`}
                  aria-disabled={busy}
                  onClick={() => {
                    if (!busy) {
                      pendingBurn.forget(checkout.id);
                      setProgress({ step: 'idle' });
                    }
                  }}
                >
                  {settled ? 'Forget it' : 'Forget it and pay again'}
                </button>
              </div>
            )}

            <div aria-live="polite" className={styles.outcome}>
              <p className={`${styles.hint} ${status || failure ? styles.hintHidden : ''}`}>
                {fromBase === null
                  ? testAccountCanPay
                    ? 'The test account lives in this tab and needs no wallet. '
                    : null
                  : 'The USDC is burned on Base, and the same amount pays this invoice on Stellar. With a test account that takes about a minute. A wallet needs test USDC and ETH on Base Sepolia. '}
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
                    {unfinished ? (
                      <>
                        {' '}
                        Nothing is lost.{' '}
                        <a
                          href={baseScanTxUrl(unfinished)}
                          target="_blank"
                          rel="noreferrer noopener"
                          className={styles.failedLink}
                        >
                          See it on Base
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
