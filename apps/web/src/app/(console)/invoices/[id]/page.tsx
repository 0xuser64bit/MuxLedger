import { Link } from '../../../../components/app-link';
import { notFound } from 'next/navigation';
import { renderSVG } from 'uqr';

import { CopyButton } from '../../../../components/copy-button';
import { IssueDestinationButton } from '../../../../components/forms/issue-destination-button';
import {
  ChevronLeftIcon,
  ExternalLinkIcon,
  PlusIcon,
  ShieldIcon,
} from '../../../../components/icons';
import { RefreshButton } from '../../../../components/refresh-button';
import {
  EmptyState,
  ErrorPanel,
  InvoiceStatusBadge,
  PageHeader,
  Panel,
  PanelBody,
  PanelHeader,
  ui,
} from '../../../../components/ui';
import {
  formatAmount,
  formatDate,
  formatDateTime,
  groupDecimalString,
  paymentProgressPercent,
  subtractDecimalStrings,
  truncateMiddle,
} from '../../../../lib/amount';
import {
  isApiClientError,
  type Customer,
  type Destination,
  type Invoice,
  type Payment,
} from '../../../../lib/api-client';
import { sortPaymentsNewest, stellarExpertTxUrl } from '../../../../lib/console';
import { isUuid } from '../../../../lib/ids';
import { loadConsoleContext, safePageError } from '../../../../lib/server/console';
import styles from '../../pages.module.css';

export const dynamic = 'force-dynamic';

export default async function InvoiceDetailPage({
  params,
}: {
  readonly params: Promise<{ readonly id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }
  const { api, asset, readOnly } = await loadConsoleContext();

  let invoice: Invoice;
  try {
    invoice = await api.getInvoice(id);
  } catch (caught) {
    if (isApiClientError(caught) && caught.status === 404) {
      notFound();
    }
    return (
      <>
        <Link href="/invoices" className={ui.backLink}>
          <ChevronLeftIcon size={14} />
          Invoices
        </Link>
        <PageHeader title="Invoice" />
        <ErrorPanel message={safePageError(caught)} action={<RefreshButton />} />
      </>
    );
  }

  let customer: Customer;
  let destinations: Destination[];
  let payments: Payment[];
  try {
    [customer, destinations, payments] = await Promise.all([
      api.getCustomer(invoice.customerId),
      api.getDestinations({ invoiceId: invoice.id }),
      api.getPayments({ invoiceId: invoice.id }),
    ]);
  } catch (caught) {
    return (
      <>
        <Link href="/invoices" className={ui.backLink}>
          <ChevronLeftIcon size={14} />
          Invoices
        </Link>
        <PageHeader title={`Invoice ${invoice.reference}`} />
        <ErrorPanel message={safePageError(caught)} action={<RefreshButton />} />
      </>
    );
  }

  const percent = paymentProgressPercent(invoice.paidAmountMinor, invoice.amountMinor);
  const overpaidExcess =
    invoice.status === 'overpaid'
      ? subtractDecimalStrings(invoice.paidAmountMinor, invoice.amountMinor)
      : '0';
  const isOverpaid = invoice.status === 'overpaid';
  const headline =
    invoice.status === 'unpaid'
      ? 'No verified payments yet.'
      : invoice.status === 'partial'
        ? percent > 0
          ? `${percent}% of the expected amount has been received.`
          : 'A partial payment has been received.'
        : invoice.status === 'paid'
          ? 'The expected amount has been received in full.'
          : `Received ${formatAmount(overpaidExcess, asset)} more than expected.`;
  const sortedPayments = sortPaymentsNewest(payments);

  return (
    <>
      <div className={styles.backLinkWrap}>
        <Link href="/invoices" className={ui.backLink}>
          <ChevronLeftIcon size={14} />
          Invoices
        </Link>
      </div>

      <PageHeader
        title={`Invoice ${invoice.reference}`}
        description={`Issued ${formatDate(invoice.createdAt)} to ${customer.name}. Status is derived from verified payments attributed through its destinations.`}
        actions={
          <>
            <Link
              href={`/customers/${customer.id}`}
              className={`${ui.btn} ${ui.btnSecondary ?? ''}`}
            >
              View customer
            </Link>
            {readOnly ? null : (
              <Link
                href={`/destinations/new?invoiceId=${invoice.id}`}
                className={`${ui.btn} ${ui.btnPrimary ?? ''}`}
              >
                <PlusIcon size={16} />
                {destinations.length === 0 ? 'Issue destination' : 'Another destination'}
              </Link>
            )}
          </>
        }
      />

      <div className={styles.detailGrid}>
        <div className={styles.detailStack}>
          <Panel>
            <div className={styles.balancePanel}>
              <div className={styles.balanceHead}>
                <div>
                  <p className={styles.balanceLabel}>Received against this invoice</p>
                  <p className={`${styles.balanceValue} tnum`}>
                    {formatAmount(invoice.paidAmountMinor, asset)}
                  </p>
                  <p className={styles.balanceSub}>{headline}</p>
                </div>
                <InvoiceStatusBadge status={invoice.status} />
              </div>

              <div
                className={styles.balanceTrack}
                role="img"
                aria-label={`${percent}% of expected amount received`}
              >
                <div
                  className={`${styles.balanceFill ?? ''} ${isOverpaid ? (styles.balanceFillOverpaid ?? '') : ''}`}
                  style={{ width: `${percent}%` }}
                />
              </div>

              <dl className={styles.balanceStats}>
                <div>
                  <dt className={styles.balanceStatLabel}>Expected</dt>
                  <dd className={`${styles.balanceStatValue} tnum`}>
                    {formatAmount(invoice.amountMinor, asset)}
                  </dd>
                </div>
                <div>
                  <dt className={styles.balanceStatLabel}>Received</dt>
                  <dd className={`${styles.balanceStatValue} tnum`}>
                    {formatAmount(invoice.paidAmountMinor, asset)}
                  </dd>
                </div>
                <div>
                  <dt className={styles.balanceStatLabel}>
                    {isOverpaid ? 'Overpaid by' : 'Outstanding'}
                  </dt>
                  <dd className={`${styles.balanceStatValue} tnum`}>
                    {formatAmount(
                      isOverpaid ? overpaidExcess : invoice.outstandingAmountMinor,
                      asset,
                    )}
                  </dd>
                </div>
              </dl>
            </div>
          </Panel>

          <Panel>
            <PanelHeader
              title="Payments on this invoice"
              subtitle="Verified SAC transfers attributed through this invoice's destinations, newest first."
            />
            {sortedPayments.length === 0 ? (
              <PanelBody>
                <EmptyState
                  title="No verified payments yet"
                  description="When a payer sends the configured asset to this invoice's W… destination, the worker verifies the SAC event against the successful transaction and records it here."
                />
              </PanelBody>
            ) : (
              <div className={ui.tableWrap}>
                <table className={ui.table}>
                  <thead>
                    <tr>
                      <th className={ui.num}>Amount</th>
                      <th>From</th>
                      <th>Verified in ledger</th>
                      <th>Transaction</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedPayments.map((payment) => (
                      <tr key={payment.eventId}>
                        <td data-label="Amount" className={`${ui.num} ${ui.cellStrong} tnum`}>
                          {formatAmount(payment.amountMinor, asset)}
                        </td>
                        <td data-label="From">
                          <span className={ui.cellMono} title={payment.fromAddress}>
                            {payment.fromAddress.slice(0, 8)}…{payment.fromAddress.slice(-6)}
                          </span>
                        </td>
                        <td data-label="Verified in ledger">
                          <div className={ui.cellStack}>
                            <span className={ui.cellStrong}>
                              #{groupDecimalString(String(payment.ledger))}
                            </span>
                            <span className={ui.cellSub}>
                              {formatDateTime(payment.eventLedgerClosedAt)}
                            </span>
                          </div>
                        </td>
                        <td data-label="Transaction">
                          <div className={ui.cellStack}>
                            <a
                              href={stellarExpertTxUrl(payment.txHash)}
                              target="_blank"
                              rel="noreferrer noopener"
                              className={styles.expertLink}
                            >
                              <span className="mono">
                                {payment.txHash.slice(0, 8)}…{payment.txHash.slice(-6)}
                              </span>
                              <ExternalLinkIcon size={13} />
                              <span className="srOnly">
                                {' '}
                                (opens on Stellar Expert in a new tab)
                              </span>
                            </a>
                            <span className={`${ui.cellSub} mono`} title={payment.eventId}>
                              Event {truncateMiddle(payment.eventId, 6, 4)} · muxed ID{' '}
                              {payment.muxedId}
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>

        <div className={styles.detailStack}>
          <Panel>
            <PanelHeader
              title="Payment destination"
              subtitle="Share the W… address with the payer. Funds settle to the pooled contract and are attributed by muxed ID."
            />
            <PanelBody>
              {destinations.length === 0 ? (
                <EmptyState
                  title="No destination issued"
                  description={
                    readOnly
                      ? 'No destination is attached to this invoice in the demo workspace.'
                      : 'Issue an immutable CAP-84 address for this invoice. It creates nothing on-chain and can be shared immediately.'
                  }
                  action={readOnly ? undefined : <IssueDestinationButton invoiceId={invoice.id} />}
                />
              ) : (
                <div className={styles.destinationList}>
                  {destinations.map((destination) => (
                    <article key={destination.id} className={styles.destinationCard}>
                      <div className={styles.destinationAddressRow}>
                        <p className={styles.destinationAddress}>{destination.address}</p>
                        <CopyButton
                          value={destination.address}
                          compact
                          label="Copy destination address"
                        />
                      </div>
                      <div className={styles.destinationMetaGrid}>
                        <div
                          className={styles.qrBox}
                          role="img"
                          aria-label={`QR code for destination ${destination.muxedId}`}
                          dangerouslySetInnerHTML={{
                            __html: renderSVG(destination.address, {
                              ecc: 'M',
                              border: 2,
                              blackColor: '#0f211f',
                              whiteColor: '#fffefa',
                            }),
                          }}
                        />
                        <div className={styles.destinationMetaItems}>
                          <div>
                            <p className={styles.metaLabel}>Muxed ID</p>
                            <p className={styles.metaValue}>{destination.muxedId}</p>
                          </div>
                          <div>
                            <p className={styles.metaLabel}>Issued</p>
                            <p className={styles.metaValue}>{formatDate(destination.createdAt)}</p>
                          </div>
                          <Link href={`/destinations/${destination.id}`} className={ui.rowLink}>
                            Open destination
                          </Link>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </PanelBody>
          </Panel>

          <Panel>
            <PanelHeader title="Invoice details" />
            <PanelBody>
              <dl className={ui.kvList}>
                <div className={ui.kvRow}>
                  <dt>Customer</dt>
                  <dd>
                    <Link href={`/customers/${customer.id}`} className={ui.rowLink}>
                      {customer.name}
                    </Link>
                  </dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Reference</dt>
                  <dd>{invoice.reference}</dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Created</dt>
                  <dd>{formatDateTime(invoice.createdAt)}</dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Asset contract</dt>
                  <dd className={ui.kvStack}>
                    <span className={`${styles.kvMono} mono`} title={invoice.assetContractId}>
                      {invoice.assetContractId.slice(0, 10)}…{invoice.assetContractId.slice(-6)}
                    </span>
                    <span className={styles.kvActions}>
                      <CopyButton
                        value={invoice.assetContractId}
                        compact
                        label="Copy asset contract"
                      />
                    </span>
                  </dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Destinations</dt>
                  <dd>{destinations.length}</dd>
                </div>
              </dl>
            </PanelBody>
          </Panel>

          <div className={styles.infoCard}>
            <h2 className={styles.infoTitle}>How this reconciles</h2>
            <ul className={styles.infoList}>
              <li>
                <ShieldIcon size={15} />
                <span>
                  Only verified payments to destinations linked to this invoice count toward its
                  totals. Unmatched transfers are shown on the Payments page instead.
                </span>
              </li>
              <li>
                <ShieldIcon size={15} />
                <span>
                  Amounts are summed as exact integers; this invoice panel is an off-chain ledger
                  view, not the pooled contract&apos;s on-chain balance.
                </span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </>
  );
}
