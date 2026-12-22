import { Link } from '../../../../components/app-link';
import { notFound } from 'next/navigation';

import { CopyButton } from '../../../../components/copy-button';
import { ChevronLeftIcon, ExternalLinkIcon, PlusIcon } from '../../../../components/icons';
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
  formatDateTime,
  groupDecimalString,
  sumDecimalStrings,
} from '../../../../lib/amount';
import {
  isApiClientError,
  type Customer,
  type Destination,
  type Invoice,
  type Payment,
} from '../../../../lib/api-client';
import {
  paymentAttribution,
  pluralize,
  sortByCreatedAtDesc,
  sortPaymentsNewest,
  stellarExpertTxUrl,
} from '../../../../lib/console';
import { isUuid } from '../../../../lib/ids';
import { loadConsoleContext, safePageError } from '../../../../lib/server/console';
import styles from '../../pages.module.css';

export const dynamic = 'force-dynamic';

export default async function CustomerDetailPage({
  params,
}: {
  readonly params: Promise<{ readonly id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }
  const { api, asset, readOnly } = await loadConsoleContext();

  let customer: Customer;
  try {
    customer = await api.getCustomer(id);
  } catch (caught) {
    if (isApiClientError(caught) && caught.status === 404) {
      notFound();
    }
    return (
      <>
        <Link href="/customers" className={ui.backLink}>
          <ChevronLeftIcon size={14} />
          Customers
        </Link>
        <PageHeader title="Customer" />
        <ErrorPanel message={safePageError(caught)} action={<RefreshButton />} />
      </>
    );
  }

  let invoices: Invoice[];
  let destinations: Destination[];
  let payments: Payment[];
  try {
    const [customerInvoices, customerDestinations, customerPayments] = await Promise.all([
      api.getInvoices({ customerId: customer.id }),
      api.getDestinations({ customerId: customer.id }),
      api.getPayments({ customerId: customer.id }),
    ]);
    invoices = sortByCreatedAtDesc(customerInvoices);
    destinations = sortByCreatedAtDesc(customerDestinations);
    payments = sortPaymentsNewest(customerPayments);
  } catch (caught) {
    return (
      <>
        <Link href="/customers" className={ui.backLink}>
          <ChevronLeftIcon size={14} />
          Customers
        </Link>
        <PageHeader title={customer.name} />
        <ErrorPanel message={safePageError(caught)} action={<RefreshButton />} />
      </>
    );
  }

  const invoicesById = new Map(invoices.map((invoice) => [invoice.id, invoice]));
  const totalExpected = sumDecimalStrings(invoices.map((invoice) => invoice.amountMinor));
  const totalReceived = sumDecimalStrings(payments.map((payment) => payment.amountMinor));
  const totalOutstanding = sumDecimalStrings(
    invoices.map((invoice) => invoice.outstandingAmountMinor),
  );
  const customerAccountPayments = payments.filter(
    (payment) => paymentAttribution(payment) === 'customer',
  ).length;

  return (
    <>
      <div className={styles.backLinkWrap}>
        <Link href="/customers" className={ui.backLink}>
          <ChevronLeftIcon size={14} />
          Customers
        </Link>
      </div>

      <PageHeader
        title={customer.name}
        description={
          customer.externalRef
            ? `External reference ${customer.externalRef} · added ${formatDateTime(customer.createdAt)}`
            : `Customer since ${formatDateTime(customer.createdAt)}`
        }
        actions={
          readOnly ? undefined : (
            <>
              <Link
                href={`/destinations/new?customerId=${customer.id}`}
                className={`${ui.btn} ${ui.btnSecondary ?? ''}`}
              >
                Issue destination
              </Link>
              <Link
                href={`/invoices/new?customerId=${customer.id}`}
                className={`${ui.btn} ${ui.btnPrimary ?? ''}`}
              >
                <PlusIcon size={16} />
                New invoice
              </Link>
            </>
          )
        }
      />

      <div className={styles.statStrip}>
        <div className={styles.statBox}>
          <p className={styles.statLabel}>Invoices</p>
          <p className={styles.statValue}>{invoices.length}</p>
          <p className={styles.statSub}>{pluralize(destinations.length, 'destination')}</p>
        </div>
        <div className={styles.statBox}>
          <p className={styles.statLabel}>Total expected</p>
          <p className={`${styles.statValue} ${styles.statValueMono ?? ''} tnum`}>
            {formatAmount(totalExpected, asset)}
          </p>
        </div>
        <div className={styles.statBox}>
          <p className={styles.statLabel}>Received</p>
          <p className={`${styles.statValue} ${styles.statValueMono ?? ''} tnum`}>
            {formatAmount(totalReceived, asset)}
          </p>
          {customerAccountPayments > 0 ? (
            <p className={styles.statSub}>
              Includes {pluralize(customerAccountPayments, 'customer-account payment')}
            </p>
          ) : null}
        </div>
        <div className={styles.statBox}>
          <p className={styles.statLabel}>Outstanding</p>
          <p className={`${styles.statValue} ${styles.statValueMono ?? ''} tnum`}>
            {formatAmount(totalOutstanding, asset)}
          </p>
        </div>
      </div>

      <div className={styles.detailGrid}>
        <div className={styles.detailStack}>
          <Panel>
            <PanelHeader
              title="Invoices"
              subtitle={`${pluralize(invoices.length, 'invoice')} for this customer.`}
            />
            {invoices.length === 0 ? (
              <PanelBody>
                <EmptyState
                  title="No invoices yet"
                  description={
                    readOnly
                      ? 'This customer has no invoices in the demo workspace.'
                      : 'Create an invoice to set an exact expected amount for a payment destination.'
                  }
                  action={
                    readOnly ? undefined : (
                      <Link
                        href={`/invoices/new?customerId=${customer.id}`}
                        className={`${ui.btn} ${ui.btnPrimary ?? ''}`}
                      >
                        <PlusIcon size={16} />
                        New invoice
                      </Link>
                    )
                  }
                />
              </PanelBody>
            ) : (
              <div className={ui.tableWrap}>
                <table className={ui.table}>
                  <thead>
                    <tr>
                      <th>Invoice</th>
                      <th>Status</th>
                      <th className={ui.num}>Expected</th>
                      <th className={ui.num}>Received</th>
                      <th className={ui.num}>Outstanding</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((invoice) => (
                      <tr key={invoice.id}>
                        <td className={ui.cellMain} data-label="Invoice">
                          <Link href={`/invoices/${invoice.id}`} className={ui.rowLink}>
                            {invoice.reference}
                          </Link>
                        </td>
                        <td data-label="Status">
                          <InvoiceStatusBadge status={invoice.status} />
                        </td>
                        <td data-label="Expected" className={`${ui.num} tnum`}>
                          {formatAmount(invoice.amountMinor, asset)}
                        </td>
                        <td data-label="Received" className={`${ui.num} tnum`}>
                          {formatAmount(invoice.paidAmountMinor, asset)}
                        </td>
                        <td data-label="Outstanding" className={`${ui.num} ${ui.cellStrong} tnum`}>
                          {formatAmount(invoice.outstandingAmountMinor, asset)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <Panel>
            <PanelHeader
              title="Verified payments"
              subtitle="SAC transfers attributed to this customer, including customer-account payments."
            />
            {payments.length === 0 ? (
              <PanelBody>
                <EmptyState
                  title="No verified payments yet"
                  description="Payments attributed to this customer's destinations appear here after the worker verifies them from Stellar RPC."
                />
              </PanelBody>
            ) : (
              <div className={ui.tableWrap}>
                <table className={ui.table}>
                  <thead>
                    <tr>
                      <th className={ui.num}>Amount</th>
                      <th>Attribution</th>
                      <th>Ledger</th>
                      <th>Transaction</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.map((payment) => {
                      const kind = paymentAttribution(payment);
                      const invoice =
                        payment.invoiceId !== null
                          ? invoicesById.get(payment.invoiceId)
                          : undefined;
                      return (
                        <tr key={payment.eventId}>
                          <td data-label="Amount" className={`${ui.num} ${ui.cellStrong} tnum`}>
                            {formatAmount(payment.amountMinor, asset)}
                          </td>
                          <td data-label="Attribution">
                            {kind === 'invoice' && invoice ? (
                              <Link href={`/invoices/${invoice.id}`} className={ui.rowLink}>
                                {invoice.reference}
                              </Link>
                            ) : (
                              <span className={`${ui.badge} ${ui.attributionCustomer ?? ''}`}>
                                Customer account
                              </span>
                            )}
                          </td>
                          <td data-label="Ledger">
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
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>

        <div className={styles.detailStack}>
          <Panel>
            <PanelHeader
              title="Destinations"
              subtitle="Immutable W… addresses issued for this customer."
            />
            <PanelBody>
              {destinations.length === 0 ? (
                <EmptyState
                  title="No destinations yet"
                  description={
                    readOnly
                      ? 'This customer has no destinations in the demo workspace.'
                      : 'Issue a destination for an invoice, or directly for this customer account.'
                  }
                  action={
                    readOnly ? undefined : (
                      <Link
                        href={`/destinations/new?customerId=${customer.id}`}
                        className={`${ui.btn} ${ui.btnPrimary ?? ''}`}
                      >
                        Issue destination
                      </Link>
                    )
                  }
                />
              ) : (
                <div className={styles.destinationList}>
                  {destinations.map((destination) => {
                    const invoice =
                      destination.invoiceId !== null
                        ? invoicesById.get(destination.invoiceId)
                        : undefined;
                    return (
                      <article key={destination.id} className={styles.destinationCard}>
                        <div className={styles.destinationAddressRow}>
                          <p className={styles.destinationAddress}>{destination.address}</p>
                          <CopyButton
                            value={destination.address}
                            compact
                            label="Copy destination address"
                          />
                        </div>
                        <dl className={ui.kvList} style={{ marginTop: '0.8rem' }}>
                          <div className={ui.kvRow}>
                            <dt>Attached to</dt>
                            <dd>
                              {invoice ? (
                                <Link href={`/invoices/${invoice.id}`} className={ui.rowLink}>
                                  {invoice.reference}
                                </Link>
                              ) : (
                                'Customer account'
                              )}
                            </dd>
                          </div>
                          <div className={ui.kvRow}>
                            <dt>Detail</dt>
                            <dd>
                              <Link href={`/destinations/${destination.id}`} className={ui.rowLink}>
                                Open destination
                              </Link>
                            </dd>
                          </div>
                        </dl>
                      </article>
                    );
                  })}
                </div>
              )}
            </PanelBody>
          </Panel>

          <Panel>
            <PanelHeader title="Customer details" />
            <PanelBody>
              <dl className={ui.kvList}>
                <div className={ui.kvRow}>
                  <dt>External reference</dt>
                  <dd>{customer.externalRef ?? 'Not set'}</dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Added</dt>
                  <dd>{formatDateTime(customer.createdAt)}</dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Customer ID</dt>
                  <dd className={styles.kvStack}>
                    <span className={`${styles.kvMono} mono`}>{customer.id}</span>
                    <span className={styles.kvActions}>
                      <CopyButton value={customer.id} compact label="Copy customer ID" />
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
