import { Link } from '../../../../components/app-link';
import { notFound } from 'next/navigation';
import { renderSVG } from 'uqr';

import { MuxedAddress } from '../../../../components/address';
import { CopyButton } from '../../../../components/copy-button';
import { IssueDestinationButton } from '../../../../components/forms/issue-destination-button';
import { ChevronLeftIcon, ExternalLinkIcon } from '../../../../components/icons';
import { RefundButton } from '../../../../components/refund-button';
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
  compareDecimalStrings,
  formatAmount,
  formatDate,
  formatDateTime,
  groupDecimalString,
  paymentProgressPercent,
  subtractDecimalStrings,
} from '../../../../lib/amount';
import {
  isApiClientError,
  type Customer,
  type Destination,
  type Invoice,
  type PaymentWithRefund,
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
  let payments: PaymentWithRefund[];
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
      ? 'Nothing has arrived yet.'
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
        description={`Issued ${formatDate(invoice.createdAt)} to ${customer.name}.`}
        actions={
          <>
            {destinations.length === 0 ? null : (
              <>
                <CopyButton value={`/pay/${invoice.id}`} asUrl label="Copy checkout link" />
                <Link href={`/pay/${invoice.id}`} className={`${ui.btn} ${ui.btnSecondary}`}>
                  Open checkout
                </Link>
              </>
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
                  <p className={styles.balanceLabel}>Received</p>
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
                <div className={styles.balanceFill} style={{ width: `${percent}%` }} />
              </div>

              <dl className={styles.balanceStats}>
                <div>
                  <dt className={styles.balanceStatLabel}>Expected</dt>
                  <dd className={`${styles.balanceStatValue} tnum`}>
                    {formatAmount(invoice.amountMinor, asset)}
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
            <PanelHeader title="Payments" />
            {sortedPayments.length === 0 ? (
              <PanelBody>
                <EmptyState
                  title="No payments yet"
                  description="They appear here a few seconds after they confirm on Stellar."
                />
              </PanelBody>
            ) : (
              <div className={ui.tableWrap}>
                <table className={ui.table}>
                  <thead>
                    <tr>
                      <th className={ui.num}>Amount</th>
                      <th>From</th>
                      <th>Ledger</th>
                      <th>Transaction</th>
                      {readOnly ? null : (
                        <th>
                          <span className="srOnly">Refund</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {sortedPayments.map((payment) => (
                      <tr key={payment.eventId}>
                        <td data-label="Amount" className={`${ui.num} ${ui.cellStrong} tnum`}>
                          {formatAmount(payment.amountMinor, asset)}
                          {payment.refundedAmountMinor === null ? null : (
                            <span className={ui.cellSub}>
                              {formatAmount(payment.refundedAmountMinor, asset)} refunded
                            </span>
                          )}
                        </td>
                        <td data-label="From">
                          <span className={ui.cellMono} title={payment.fromAddress}>
                            {payment.fromAddress.slice(0, 4)}…{payment.fromAddress.slice(-4)}
                          </span>
                        </td>
                        <td data-label="Ledger">
                          <div className={ui.cellStack}>
                            <span className={ui.cellStrong}>
                              {groupDecimalString(String(payment.ledger))}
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
                          </div>
                        </td>
                        {readOnly ? null : (
                          <td className={ui.cellActions}>
                            {payment.paymentRef !== null && payment.refundedAmountMinor === null ? (
                              <RefundButton
                                payment={{ ...payment, paymentRef: payment.paymentRef }}
                                suggestedMinor={
                                  isOverpaid &&
                                  compareDecimalStrings(overpaidExcess, payment.amountMinor) < 0
                                    ? overpaidExcess
                                    : payment.amountMinor
                                }
                                treasuryId={payment.contractId}
                                asset={asset}
                              />
                            ) : null}
                          </td>
                        )}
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
            <PanelHeader title="Payment address" />
            <PanelBody>
              {destinations.length === 0 ? (
                <EmptyState
                  title="No address yet"
                  description={
                    readOnly
                      ? 'This invoice has no address, so it cannot be paid yet.'
                      : 'Issue one to get a checkout link. It costs nothing and creates nothing on-chain.'
                  }
                  action={readOnly ? undefined : <IssueDestinationButton invoiceId={invoice.id} />}
                />
              ) : (
                <div className={styles.destinationList}>
                  {destinations.map((destination) => (
                    <article key={destination.id} className={styles.destinationCard}>
                      <div className={styles.destinationAddressRow}>
                        <p className={styles.destinationAddress}>
                          <MuxedAddress value={destination.address} />
                        </p>
                        <CopyButton value={destination.address} compact label="Copy address" />
                      </div>
                      <div className={styles.destinationMetaGrid}>
                        <div
                          className={styles.qrBox}
                          role="img"
                          aria-label={`QR code for address ${destination.muxedId}`}
                          dangerouslySetInnerHTML={{
                            __html: renderSVG(destination.address, {
                              ecc: 'M',
                              border: 2,
                              blackColor: '#14161f',
                              whiteColor: '#ffffff',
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
                            Open address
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
              </dl>
            </PanelBody>
          </Panel>
        </div>
      </div>
    </>
  );
}
