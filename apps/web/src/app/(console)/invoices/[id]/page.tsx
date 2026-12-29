import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';

import { MuxedAddress } from '../../../../components/address';
import { Link } from '../../../../components/app-link';
import { CopyButton } from '../../../../components/copy-button';
import { TransactionLink } from '../../../../components/explorer-link';
import { IssueDestinationButton } from '../../../../components/forms/issue-destination-button';
import { LoadError } from '../../../../components/load-error';
import { QrCode } from '../../../../components/qr-code';
import { RefundButton } from '../../../../components/refund-button';
import { Sender } from '../../../../components/sender';
import {
  BackLink,
  EmptyState,
  InvoiceStatusBadge,
  PageHeader,
  Panel,
  PanelBody,
  PanelHeader,
  TextLink,
} from '../../../../components/ui';
import ui from '../../../../components/ui.module.css';
import {
  compareDecimalStrings,
  formatAmount,
  formatDate,
  formatDateTime,
  groupDecimalString,
  paymentProgressLabel,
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
import { sortPaymentsNewest } from '../../../../lib/console';
import { isUuid } from '../../../../lib/ids';
import { loadConsoleContext } from '../../../../lib/server/console';
import styles from '../../pages.module.css';

export const dynamic = 'force-dynamic';

interface PageProps {
  readonly params: Promise<{ readonly id: string }>;
}

/** Shared by the title and the page, so the invoice is requested once. */
const loadInvoice = cache(async (id: string) => (await loadConsoleContext()).api.getInvoice(id));

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const invoice = isUuid(id) ? await loadInvoice(id).catch(() => null) : null;
  return { title: invoice === null ? 'Invoice' : `Invoice ${invoice.reference}` };
}

export default async function InvoiceDetailPage({ params }: PageProps) {
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }
  const { api, env, assets, readOnly } = await loadConsoleContext();

  let invoice: Invoice;
  let customer: Customer;
  let destinations: Destination[];
  let payments: PaymentWithRefund[];
  try {
    // Only the customer has to wait for the invoice.
    [invoice, customer, destinations, payments] = await Promise.all([
      loadInvoice(id),
      loadInvoice(id).then(({ customerId }) => api.getCustomer(customerId)),
      api.getDestinations({ invoiceId: id }),
      api.getPayments({ invoiceId: id }),
    ]);
  } catch (caught) {
    if (isApiClientError(caught) && caught.status === 404) {
      notFound();
    }
    return (
      <LoadError title="Invoice" error={caught} back={{ href: '/invoices', label: 'Invoices' }} />
    );
  }

  const asset = assets.of(invoice.assetContractId);
  const percent = paymentProgressPercent(invoice.paidAmountMinor, invoice.amountMinor);
  const percentLabel = paymentProgressLabel(invoice.paidAmountMinor, invoice.amountMinor);
  const isOverpaid = invoice.status === 'overpaid';
  const overpaidExcess = subtractDecimalStrings(invoice.paidAmountMinor, invoice.amountMinor);
  const headline =
    invoice.status === 'unpaid'
      ? 'Nothing has arrived yet.'
      : invoice.status === 'partial'
        ? `${percentLabel} of the expected amount has been received.`
        : invoice.status === 'paid'
          ? 'The expected amount has been received in full.'
          : `Received ${formatAmount(overpaidExcess, asset)} more than expected.`;
  const sortedPayments = sortPaymentsNewest(payments);

  return (
    <>
      <BackLink href="/invoices">Invoices</BackLink>

      <PageHeader
        title={`Invoice ${invoice.reference}`}
        description={`Issued ${formatDate(invoice.createdAt)} to ${customer.name}.`}
        actions={
          destinations.length === 0 ? undefined : (
            <>
              <CopyButton value={`/pay/${invoice.id}`} asUrl label="Copy checkout link" />
              <Link href={`/pay/${invoice.id}`} className={`${ui.btn} ${ui.btnSecondary}`}>
                Open checkout
              </Link>
            </>
          )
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
                aria-label={`${percentLabel} of expected amount received`}
              >
                {invoice.status === 'unpaid' ? null : (
                  <div className={styles.balanceFill} style={{ width: `${percent}%` }} />
                )}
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
                          <div className={ui.cellStack}>
                            {formatAmount(payment.amountMinor, asset)}
                            {payment.refundedAmountMinor === null ? null : (
                              <span className={ui.cellSub}>
                                {formatAmount(payment.refundedAmountMinor, asset)} refunded
                              </span>
                            )}
                          </div>
                        </td>
                        <td data-label="From">
                          <Sender
                            address={payment.fromAddress}
                            cctpReceiverId={env.CCTP_RECEIVER_ID}
                          />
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
                          <TransactionLink hash={payment.txHash} />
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
                                fromAnotherChain={payment.fromAddress === env.CCTP_RECEIVER_ID}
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
            <PanelHeader
              title="Payment address"
              action={
                readOnly || destinations.length === 0 ? undefined : (
                  <TextLink href={`/destinations/new?invoiceId=${invoice.id}`}>Issue new</TextLink>
                )
              }
            />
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
                        <div className={styles.qrBox}>
                          <QrCode
                            value={destination.address}
                            label={`QR code for address ${destination.muxedId}`}
                          />
                        </div>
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
              </dl>
            </PanelBody>
          </Panel>
        </div>
      </div>
    </>
  );
}
