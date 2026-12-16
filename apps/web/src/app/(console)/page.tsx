import Link from 'next/link';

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
  compareDecimalStrings,
  formatAmount,
  formatDate,
  formatRelativeTime,
  groupDecimalString,
  paymentProgressPercent,
  sumDecimalStrings,
} from '../../lib/amount';
import {
  invoiceIsOpen,
  paymentAttribution,
  pluralize,
  sortPaymentsNewest,
  summarizeIngestion,
} from '../../lib/console';
import { loadConsoleContext, safePageError } from '../../lib/server/console';
import type { Customer, Destination, Invoice, OperatorStatus, Payment } from '../../lib/api-client';
import styles from './pages.module.css';

export const dynamic = 'force-dynamic';

interface OverviewData {
  readonly customers: readonly Customer[];
  readonly invoices: readonly Invoice[];
  readonly destinations: readonly Destination[];
  readonly payments: readonly Payment[];
  readonly status: OperatorStatus;
}

const TONE_CLASS: Record<string, string> = {
  ok: styles.toneOk ?? '',
  warn: styles.toneWarn ?? '',
  danger: styles.toneDanger ?? '',
  neutral: styles.toneNeutral ?? '',
};

export default async function OverviewPage() {
  const { api, asset } = await loadConsoleContext();

  let data: OverviewData | null = null;
  let error: string | null = null;

  try {
    const [customers, invoices, destinations, payments, status] = await Promise.all([
      api.getCustomers(),
      api.getInvoices(),
      api.getDestinations(),
      api.getPayments(),
      api.getStatus(),
    ]);
    data = { customers, invoices, destinations, payments, status };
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
  const { customers, invoices, destinations, payments, status } = data;
  const ingestion = summarizeIngestion(status, nowMs);

  const invoicesById = new Map(invoices.map((invoice) => [invoice.id, invoice]));
  const customersById = new Map(customers.map((customer) => [customer.id, customer]));

  const totalExpected = sumDecimalStrings(invoices.map((invoice) => invoice.amountMinor));
  const totalCollected = sumDecimalStrings(invoices.map((invoice) => invoice.paidAmountMinor));
  const totalOutstanding = sumDecimalStrings(
    invoices.map((invoice) => invoice.outstandingAmountMinor),
  );
  const progressPercent = paymentProgressPercent(totalCollected, totalExpected);
  const unmatchedPayments = payments.filter(
    (payment) => paymentAttribution(payment) === 'unmatched',
  ).length;
  const openInvoices = invoices.filter((invoice) => invoiceIsOpen(invoice.status));
  const attentionInvoices = [...openInvoices]
    .sort((left, right) =>
      compareDecimalStrings(right.outstandingAmountMinor, left.outstandingAmountMinor),
    )
    .slice(0, 4);
  const recentPayments = sortPaymentsNewest(payments).slice(0, 5);
  const isEmpty =
    customers.length === 0 &&
    invoices.length === 0 &&
    destinations.length === 0 &&
    payments.length === 0;

  const collectedDisplay = formatAmount(totalCollected, asset, { includeCode: false });
  const collectedUnit = asset ? asset.code : 'base units';

  return (
    <>
      <PageHeader
        title="Overview"
        description="Attribution position across invoices, verified SAC payments, and the live ingestion cursor on Stellar testnet."
        actions={
          <>
            <RefreshButton />
            <Link href="/invoices/new" className={`${ui.btn} ${ui.btnPrimary ?? ''}`}>
              <PlusIcon size={16} />
              New invoice
            </Link>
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
              <Link href="/customers/new" className={styles.onboardingStep}>
                <span className={styles.onboardingStepIndex}>01</span>
                <span className={styles.onboardingStepTitle}>Add a customer</span>
                <span className={styles.onboardingStepCopy}>
                  Name the business or person you are collecting from.
                </span>
              </Link>
              <Link href="/invoices/new" className={styles.onboardingStep}>
                <span className={styles.onboardingStepIndex}>02</span>
                <span className={styles.onboardingStepTitle}>Create an invoice</span>
                <span className={styles.onboardingStepCopy}>
                  Set the exact expected amount in base units.
                </span>
              </Link>
              <Link href="/destinations/new" className={styles.onboardingStep}>
                <span className={styles.onboardingStepIndex}>03</span>
                <span className={styles.onboardingStepTitle}>Issue a destination</span>
                <span className={styles.onboardingStepCopy}>
                  Share the W… address with your payer.
                </span>
              </Link>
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
                  {status.ingestion.cursor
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
                Verified payments attributed to {pluralize(invoices.length, 'invoice')} · exact
                integer base units from {pluralize(payments.length, 'verified payment')}.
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
                  <dd className={styles.positionStatValue}>{formatAmount(totalExpected, asset)}</dd>
                </div>
                <div>
                  <dt className={styles.positionStatLabel}>Outstanding</dt>
                  <dd className={styles.positionStatValue}>
                    {formatAmount(totalOutstanding, asset)}
                  </dd>
                </div>
                <div>
                  <dt className={styles.positionStatLabel}>Open invoices</dt>
                  <dd className={styles.positionStatValue}>{openInvoices.length}</dd>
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
                    {status.ingestion.cursor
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
              <p className={styles.metricValue}>{customers.length}</p>
              <p className={styles.metricHint}>Attribution owners</p>
            </Link>
            <Link href="/invoices" className={styles.metricCard}>
              <p className={styles.metricLabel}>Invoices</p>
              <p className={styles.metricValue}>{invoices.length}</p>
              <p className={styles.metricHint}>{pluralize(openInvoices.length, 'open')}</p>
            </Link>
            <Link href="/destinations" className={styles.metricCard}>
              <p className={styles.metricLabel}>Destinations</p>
              <p className={styles.metricValue}>{destinations.length}</p>
              <p className={styles.metricHint}>Immutable W… addresses</p>
            </Link>
            <Link href="/payments" className={styles.metricCard}>
              <p className={styles.metricLabel}>Verified payments</p>
              <p className={styles.metricValue}>{payments.length}</p>
              <p className={styles.metricHint}>
                {unmatchedPayments === 0
                  ? 'All attributed'
                  : `${pluralize(unmatchedPayments, 'unmatched')}`}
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
                        const invoice =
                          payment.invoiceId !== null
                            ? invoicesById.get(payment.invoiceId)
                            : undefined;
                        const customer =
                          payment.customerId !== null
                            ? customersById.get(payment.customerId)
                            : undefined;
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
                                {kind === 'invoice' && invoice ? (
                                  <Link href={`/invoices/${invoice.id}`} className={ui.rowLink}>
                                    {invoice.reference}
                                  </Link>
                                ) : kind === 'customer' && customer ? (
                                  <>
                                    <Link href={`/customers/${customer.id}`} className={ui.rowLink}>
                                      {customer.name}
                                    </Link>
                                    <span className={ui.fieldHint}>Customer account</span>
                                  </>
                                ) : (
                                  <span className={`${ui.badge} ${ui.attributionUnmatched ?? ''}`}>
                                    Unmatched
                                  </span>
                                )}
                                {kind === 'invoice' && customer ? (
                                  <span className={ui.fieldHint}>{customer.name}</span>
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
                    openInvoices.length === 0
                      ? 'Everything expected has been received.'
                      : `${pluralize(openInvoices.length, 'invoice')} awaiting payment`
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
                    {attentionInvoices.map((invoice) => {
                      const customer = customersById.get(invoice.customerId);
                      return (
                        <li key={invoice.id}>
                          <Link href={`/invoices/${invoice.id}`} className={styles.invoiceListItem}>
                            <span className={styles.invoiceListMain}>
                              <span className={styles.invoiceListRef}>{invoice.reference}</span>
                              <span className={styles.invoiceListMeta}>
                                {customer?.name ?? 'Unknown customer'}
                              </span>
                            </span>
                            <span className={styles.invoiceListRight}>
                              <InvoiceStatusBadge status={invoice.status} />
                              <span className={styles.invoiceListAmount}>
                                {formatAmount(invoice.outstandingAmountMinor, asset)} due
                              </span>
                            </span>
                          </Link>
                        </li>
                      );
                    })}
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
