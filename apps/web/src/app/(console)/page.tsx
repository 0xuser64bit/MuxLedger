import type { ReactNode } from 'react';

import { Link } from '../../components/app-link';
import { ArrowRightIcon, CheckIcon, ClockIcon, PlusIcon, ShieldIcon } from '../../components/icons';
import { RefreshButton } from '../../components/refresh-button';
import {
  EmptyState,
  ErrorPanel,
  InvoiceStatusBadge,
  PageHeader,
  Panel,
  PanelBody,
  PanelHeader,
  TextLink,
  ui,
} from '../../components/ui';
import {
  formatAmount,
  formatDate,
  formatRelativeTime,
  groupDecimalString,
  paymentProgressPercent,
} from '../../lib/amount';
import {
  paymentAttribution,
  pluralize,
  summarizeIngestion,
  type IngestionTone,
} from '../../lib/console';
import { loadConsoleContext, safePageError } from '../../lib/server/console';
import type { OperatorStatus, Overview } from '../../lib/api-client';
import styles from './pages.module.css';

export const dynamic = 'force-dynamic';

interface OverviewData {
  readonly overview: Overview;
  readonly status: OperatorStatus;
}

const TONE_CLASS: Record<IngestionTone, string> = {
  ok: styles.toneOk ?? '',
  warn: styles.toneWarn ?? '',
  danger: styles.toneDanger ?? '',
  neutral: styles.toneNeutral ?? '',
};

function OnboardingStep({
  href,
  index,
  title,
  children,
  readOnly,
}: {
  readonly href: string;
  readonly index: string;
  readonly title: string;
  readonly children: ReactNode;
  readonly readOnly: boolean;
}) {
  const content = (
    <>
      <span className={styles.onboardingStepIndex}>{index}</span>
      <span className={styles.onboardingStepTitle}>{title}</span>
      <span className={styles.onboardingStepCopy}>{children}</span>
    </>
  );
  return readOnly ? (
    <div className={styles.onboardingStep}>{content}</div>
  ) : (
    <Link href={href} className={styles.onboardingStep}>
      {content}
    </Link>
  );
}

export default async function OverviewPage() {
  const { api, asset, readOnly } = await loadConsoleContext();

  let data: OverviewData | null = null;
  let error: string | null = null;

  try {
    const [overview, status] = await Promise.all([api.getOverview(), api.getStatus()]);
    data = { overview, status };
  } catch (caught) {
    error = safePageError(caught);
  }

  if (data === null) {
    return (
      <>
        <PageHeader
          title="Overview"
          description="Attributed payments and invoice balances on Stellar testnet."
        />
        <ErrorPanel
          message={error ?? 'The console could not load this data.'}
          action={<RefreshButton />}
        />
      </>
    );
  }

  const nowMs = Date.now();
  const { overview, status } = data;
  const { counts, totals, recentPayments, attentionInvoices } = overview;
  const ingestion = summarizeIngestion(status, nowMs);
  const progressPercent = paymentProgressPercent(
    totals.collectedAmountMinor,
    totals.expectedAmountMinor,
  );
  const isEmpty =
    counts.customers === 0 &&
    counts.invoices === 0 &&
    counts.destinations === 0 &&
    counts.payments === 0;

  const collectedDisplay = formatAmount(totals.collectedAmountMinor, asset, {
    includeCode: false,
  });
  const collectedUnit = asset ? asset.code : 'base units';

  return (
    <>
      <PageHeader
        title="Overview"
        description="Attribution position across invoices, verified SAC payments, and the live ingestion cursor on Stellar testnet."
        actions={
          <>
            <RefreshButton />
            {readOnly ? null : (
              <Link href="/invoices/new" className={`${ui.btn} ${ui.btnPrimary ?? ''}`}>
                <PlusIcon size={16} />
                New invoice
              </Link>
            )}
          </>
        }
      />

      {isEmpty ? (
        <div className={styles.heroGrid}>
          <section className={styles.onboardingPanel} aria-labelledby="onboarding-title">
            <h2 id="onboarding-title" className={styles.onboardingTitle}>
              Start with a customer, an invoice, and a destination.
            </h2>
            <p className={styles.onboardingCopy}>
              MuxLedger gives each receivable its own CAP-84 muxed contract address. When a payer
              sends the asset to that W… address, the worker verifies the SAC event and this ledger
              updates itself.
            </p>
            <div className={styles.onboardingSteps}>
              <OnboardingStep
                href="/customers/new"
                index="01"
                title="Add a customer"
                readOnly={readOnly}
              >
                Name the business or person you are collecting from.
              </OnboardingStep>
              <OnboardingStep
                href="/invoices/new"
                index="02"
                title="Create an invoice"
                readOnly={readOnly}
              >
                Set the exact expected amount in base units.
              </OnboardingStep>
              <OnboardingStep
                href="/destinations/new"
                index="03"
                title="Issue a destination"
                readOnly={readOnly}
              >
                Share the W… address with your payer.
              </OnboardingStep>
            </div>
          </section>

          <aside
            className={`${ui.panel} ${styles.ingestionCard ?? ''}`}
            aria-labelledby="ingestion-title"
          >
            <div className={styles.ingestionTop}>
              <h2 id="ingestion-title" className={styles.ingestionTitle}>
                Ingestion
              </h2>
              <span
                className={`${styles.ingestionState ?? ''} ${TONE_CLASS[ingestion.tone] ?? ''}`}
              >
                <span className={styles.stateDot} aria-hidden="true" />
                {ingestion.label}
              </span>
            </div>
            <p className={styles.ingestionDetail}>{ingestion.detail}</p>
            <dl className={styles.ingestionList}>
              <div className={styles.ingestionRow}>
                <dt>Cursor ledger</dt>
                <dd>
                  {status.ingestion.cursor?.nextLedger != null
                    ? groupDecimalString(String(status.ingestion.cursor.nextLedger))
                    : '—'}
                </dd>
              </div>
              <div className={styles.ingestionRow}>
                <dt>Latest ledger</dt>
                <dd>
                  {status.ingestion.cursor?.latestLedger != null
                    ? groupDecimalString(String(status.ingestion.cursor.latestLedger))
                    : '—'}
                </dd>
              </div>
              <div className={styles.ingestionRow}>
                <dt>Last polled</dt>
                <dd>
                  {status.ingestion.cursor?.lastPolledAt
                    ? formatRelativeTime(status.ingestion.cursor.lastPolledAt, nowMs)
                    : '—'}
                </dd>
              </div>
            </dl>
            <div className={styles.ingestionLink}>
              <TextLink href="/network">Network details</TextLink>
            </div>
          </aside>
        </div>
      ) : (
        <>
          <div className={styles.heroGrid}>
            <section className={styles.positionPanel} aria-labelledby="position-title">
              <div className={styles.positionTop}>
                <p id="position-title" className={styles.positionLabel}>
                  Attributed position
                </p>
                <span className={styles.positionScope}>Off-chain ledger</span>
              </div>
              <div className={styles.positionValueRow}>
                <p className={`${styles.positionValue} tnum`} data-testid="collected-total">
                  {collectedDisplay}
                </p>
                <span className={styles.positionUnit}>{collectedUnit}</span>
              </div>
              <p className={styles.positionCaption}>
                Attributed totals across {pluralize(counts.invoices, 'invoice')} · exact integer
                base units from{' '}
                {pluralize(counts.invoiceAttributedPayments, 'invoice-attributed payment')}.
              </p>

              <div className={styles.positionGauge}>
                <div
                  className={styles.gaugeTrack}
                  role="img"
                  aria-label={`Collected ${progressPercent}% of total expected`}
                >
                  <div className={styles.gaugeFill} style={{ width: `${progressPercent}%` }} />
                </div>
              </div>

              <dl className={styles.positionStats}>
                <div>
                  <dt className={styles.positionStatLabel}>Total expected</dt>
                  <dd className={styles.positionStatValue}>
                    {formatAmount(totals.expectedAmountMinor, asset)}
                  </dd>
                </div>
                <div>
                  <dt className={styles.positionStatLabel}>Outstanding</dt>
                  <dd className={styles.positionStatValue}>
                    {formatAmount(totals.outstandingAmountMinor, asset)}
                  </dd>
                </div>
                <div>
                  <dt className={styles.positionStatLabel}>Open invoices</dt>
                  <dd className={styles.positionStatValue}>{counts.openInvoices}</dd>
                </div>
              </dl>

              <p className={styles.positionNote}>
                <ShieldIcon size={14} />
                Attribution ledger only — this is not the pooled on-chain contract balance. Each W…
                address has no separate on-chain balance.
              </p>
            </section>

            <aside
              className={`${ui.panel} ${styles.ingestionCard ?? ''}`}
              aria-labelledby="ingestion-title"
            >
              <div className={styles.ingestionTop}>
                <h2 id="ingestion-title" className={styles.ingestionTitle}>
                  Ingestion
                </h2>
                <span
                  className={`${styles.ingestionState ?? ''} ${TONE_CLASS[ingestion.tone] ?? ''}`}
                >
                  <span className={styles.stateDot} aria-hidden="true" />
                  {ingestion.label}
                </span>
              </div>
              <p className={styles.ingestionDetail}>{ingestion.detail}</p>
              <dl className={styles.ingestionList}>
                <div className={styles.ingestionRow}>
                  <dt>Cursor ledger</dt>
                  <dd>
                    {status.ingestion.cursor?.nextLedger != null
                      ? groupDecimalString(String(status.ingestion.cursor.nextLedger))
                      : '—'}
                  </dd>
                </div>
                <div className={styles.ingestionRow}>
                  <dt>Latest ledger</dt>
                  <dd>
                    {status.ingestion.cursor?.latestLedger != null
                      ? groupDecimalString(String(status.ingestion.cursor.latestLedger))
                      : '—'}
                  </dd>
                </div>
                <div className={styles.ingestionRow}>
                  <dt>Last polled</dt>
                  <dd>
                    {status.ingestion.cursor?.lastPolledAt
                      ? formatRelativeTime(status.ingestion.cursor.lastPolledAt, nowMs)
                      : '—'}
                  </dd>
                </div>
              </dl>
              <div className={styles.ingestionLink}>
                <TextLink href="/network">Network details</TextLink>
              </div>
            </aside>
          </div>

          <div className={styles.metricStrip}>
            <Link href="/customers" className={styles.metricCard}>
              <p className={styles.metricLabel}>Customers</p>
              <p className={styles.metricValue}>{counts.customers}</p>
              <p className={styles.metricHint}>Attribution owners</p>
            </Link>
            <Link href="/invoices" className={styles.metricCard}>
              <p className={styles.metricLabel}>Invoices</p>
              <p className={styles.metricValue}>{counts.invoices}</p>
              <p className={styles.metricHint}>{pluralize(counts.openInvoices, 'open')}</p>
            </Link>
            <Link href="/destinations" className={styles.metricCard}>
              <p className={styles.metricLabel}>Destinations</p>
              <p className={styles.metricValue}>{counts.destinations}</p>
              <p className={styles.metricHint}>Immutable W… addresses</p>
            </Link>
            <Link href="/payments" className={styles.metricCard}>
              <p className={styles.metricLabel}>Verified payments</p>
              <p className={styles.metricValue}>{counts.payments}</p>
              <p className={styles.metricHint}>
                {counts.payments === 0
                  ? 'Awaiting first payment'
                  : counts.unmatchedPayments === 0
                    ? 'All attributed'
                    : `${pluralize(counts.unmatchedPayments, 'unmatched')}`}
              </p>
            </Link>
          </div>

          <div className={styles.overviewGrid}>
            <Panel>
              <PanelHeader
                title="Recent verified payments"
                subtitle="Newest verified SAC transfers across all destinations."
                action={<TextLink href="/payments">All payments</TextLink>}
              />
              {recentPayments.length === 0 ? (
                <PanelBody>
                  <EmptyState
                    title="No verified payments yet"
                    description="When a payer sends the asset to an issued W… destination, verified SAC events appear here after the worker confirms them."
                  />
                </PanelBody>
              ) : (
                <div className={`${ui.tableWrap ?? ''}`}>
                  <table className={ui.table}>
                    <thead>
                      <tr>
                        <th>Payment</th>
                        <th>Attributed to</th>
                        <th className={ui.num}>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentPayments.map((payment) => {
                        const kind = paymentAttribution(payment);
                        const hasInvoice =
                          payment.invoiceId !== null && payment.invoiceReference !== null;
                        const hasCustomer =
                          payment.customerId !== null && payment.customerName !== null;
                        return (
                          <tr key={payment.eventId}>
                            <td className={ui.cellMain} data-label="Payment">
                              <span className={`${ui.cellStrong} ${ui.cellMono}`}>
                                {payment.fromAddress.slice(0, 6)}…{payment.fromAddress.slice(-4)}
                              </span>
                              <span className={ui.cellSub}>
                                Ledger {groupDecimalString(String(payment.ledger))} ·{' '}
                                {formatDate(payment.eventLedgerClosedAt)}
                              </span>
                            </td>
                            <td data-label="Attributed to">
                              <div className={styles.attributionCell}>
                                {kind === 'invoice' && hasInvoice ? (
                                  <Link
                                    href={`/invoices/${payment.invoiceId ?? ''}`}
                                    className={ui.rowLink}
                                  >
                                    {payment.invoiceReference}
                                  </Link>
                                ) : kind === 'customer' && hasCustomer ? (
                                  <>
                                    <Link
                                      href={`/customers/${payment.customerId ?? ''}`}
                                      className={ui.rowLink}
                                    >
                                      {payment.customerName}
                                    </Link>
                                    <span className={ui.fieldHint}>Customer account</span>
                                  </>
                                ) : (
                                  <span className={`${ui.badge} ${ui.attributionUnmatched ?? ''}`}>
                                    Unmatched
                                  </span>
                                )}
                                {kind === 'invoice' && payment.customerName !== null ? (
                                  <span className={ui.fieldHint}>{payment.customerName}</span>
                                ) : null}
                              </div>
                            </td>
                            <td data-label="Amount" className={`${ui.num} ${ui.cellStrong} tnum`}>
                              {formatAmount(payment.amountMinor, asset)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <div className={styles.stack}>
              <Panel>
                <PanelHeader
                  title="Open invoices"
                  subtitle={
                    counts.openInvoices === 0
                      ? 'Everything expected has been received.'
                      : `${pluralize(counts.openInvoices, 'invoice')} awaiting payment`
                  }
                  action={<TextLink href="/invoices">All invoices</TextLink>}
                />
                {attentionInvoices.length === 0 ? (
                  <PanelBody>
                    <EmptyState
                      title="No open invoices"
                      description="Every invoice is fully paid. New invoices will appear here until their expected amount is received."
                    />
                  </PanelBody>
                ) : (
                  <ul className={styles.invoiceList}>
                    {attentionInvoices.map((invoice) => (
                      <li key={invoice.id}>
                        <Link href={`/invoices/${invoice.id}`} className={styles.invoiceListItem}>
                          <span className={styles.invoiceListMain}>
                            <span className={styles.invoiceListRef}>{invoice.reference}</span>
                            <span className={styles.invoiceListMeta}>{invoice.customerName}</span>
                          </span>
                          <span className={styles.invoiceListRight}>
                            <InvoiceStatusBadge status={invoice.status} />
                            <span className={styles.invoiceListAmount}>
                              {formatAmount(invoice.outstandingAmountMinor, asset)} due
                            </span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>

              <div className={styles.infoCard}>
                <h2 className={styles.infoTitle}>How attribution works</h2>
                <ul className={styles.infoList}>
                  <li>
                    <CheckIcon size={15} />
                    <span>
                      Issued W… addresses encode the pooled contract and a random uint64 muxed ID.
                    </span>
                  </li>
                  <li>
                    <ClockIcon size={15} />
                    <span>
                      The worker polls Stellar RPC, verifies each SAC transfer, and advances its
                      cursor only after a complete scan.
                    </span>
                  </li>
                  <li>
                    <ArrowRightIcon size={15} />
                    <span>
                      Matching payments update invoice status instantly; unmatched payments stay
                      visible on the Payments page.
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}
