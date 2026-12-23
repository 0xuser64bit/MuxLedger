import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';

import { MuxedAddress } from '../../../../components/address';
import { Link } from '../../../../components/app-link';
import { CopyButton } from '../../../../components/copy-button';
import { TransactionLink } from '../../../../components/explorer-link';
import { PlusIcon } from '../../../../components/icons';
import { LoadError } from '../../../../components/load-error';
import {
  BackLink,
  EmptyState,
  InvoiceStatusBadge,
  PageHeader,
  Panel,
  PanelBody,
  PanelHeader,
} from '../../../../components/ui';
import ui from '../../../../components/ui.module.css';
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
} from '../../../../lib/console';
import { isUuid } from '../../../../lib/ids';
import { loadConsoleContext } from '../../../../lib/server/console';
import styles from '../../pages.module.css';

export const dynamic = 'force-dynamic';

interface PageProps {
  readonly params: Promise<{ readonly id: string }>;
}

/** Shared by the title and the page, so the customer is requested once. */
const loadCustomer = cache(async (id: string) => (await loadConsoleContext()).api.getCustomer(id));

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const customer = isUuid(id) ? await loadCustomer(id).catch(() => null) : null;
  return { title: customer?.name ?? 'Customer' };
}

export default async function CustomerDetailPage({ params }: PageProps) {
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }
  const { api, asset, readOnly } = await loadConsoleContext();

  let customer: Customer;
  let invoices: Invoice[];
  let destinations: Destination[];
  let payments: Payment[];
  try {
    [customer, invoices, destinations, payments] = await Promise.all([
      loadCustomer(id),
      api.getInvoices({ customerId: id }).then(sortByCreatedAtDesc),
      api.getDestinations({ customerId: id }).then(sortByCreatedAtDesc),
      api.getPayments({ customerId: id }).then(sortPaymentsNewest),
    ]);
  } catch (caught) {
    if (isApiClientError(caught) && caught.status === 404) {
      notFound();
    }
    return (
      <LoadError
        title="Customer"
        error={caught}
        back={{ href: '/customers', label: 'Customers' }}
      />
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
      <BackLink href="/customers">Customers</BackLink>

      <PageHeader
        title={customer.name}
        description={
          customer.externalRef
            ? `Reference ${customer.externalRef}, added ${formatDateTime(customer.createdAt)}`
            : `Customer since ${formatDateTime(customer.createdAt)}`
        }
        actions={
          readOnly ? undefined : (
            <>
              <Link
                href={`/destinations/new?customerId=${customer.id}`}
                className={`${ui.btn} ${ui.btnSecondary}`}
              >
                Issue address
              </Link>
              <Link
                href={`/invoices/new?customerId=${customer.id}`}
                className={`${ui.btn} ${ui.btnPrimary}`}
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
          <p className={styles.statSub}>{pluralize(destinations.length, 'address', 'addresses')}</p>
        </div>
        <div className={styles.statBox}>
          <p className={styles.statLabel}>Total expected</p>
          <p className={`${styles.statValue} tnum`}>{formatAmount(totalExpected, asset)}</p>
        </div>
        <div className={styles.statBox}>
          <p className={styles.statLabel}>Received</p>
          <p className={`${styles.statValue} tnum`}>{formatAmount(totalReceived, asset)}</p>
          {customerAccountPayments > 0 ? (
            <p className={styles.statSub}>
              {pluralize(customerAccountPayments, 'payment')} without an invoice
            </p>
          ) : null}
        </div>
        <div className={styles.statBox}>
          <p className={styles.statLabel}>Outstanding</p>
          <p className={`${styles.statValue} tnum`}>{formatAmount(totalOutstanding, asset)}</p>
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
                      : 'Create one with the exact amount you expect, then send its checkout link.'
                  }
                  action={
                    readOnly ? undefined : (
                      <Link
                        href={`/invoices/new?customerId=${customer.id}`}
                        className={`${ui.btn} ${ui.btnPrimary}`}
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
              title="Payments"
              subtitle="Everything this customer has paid, with or without an invoice."
            />
            {payments.length === 0 ? (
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
                      <th>For</th>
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
                          <td data-label="For">
                            {kind === 'invoice' && invoice ? (
                              <Link href={`/invoices/${invoice.id}`} className={ui.rowLink}>
                                {invoice.reference}
                              </Link>
                            ) : (
                              <span className={`${ui.badge} ${ui.attributionCustomer}`}>
                                Customer account
                              </span>
                            )}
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
            <PanelHeader title="Addresses" subtitle="Every address issued for this customer." />
            <PanelBody>
              {destinations.length === 0 ? (
                <EmptyState
                  title="No addresses yet"
                  description={
                    readOnly
                      ? 'This customer has no addresses in the demo workspace.'
                      : 'Issue one for an invoice, or for the customer without an invoice.'
                  }
                  action={
                    readOnly ? undefined : (
                      <Link
                        href={`/destinations/new?customerId=${customer.id}`}
                        className={`${ui.btn} ${ui.btnPrimary}`}
                      >
                        Issue address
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
                          <p className={styles.destinationAddress}>
                            <MuxedAddress value={destination.address} />
                          </p>
                          <CopyButton value={destination.address} compact label="Copy address" />
                        </div>
                        <dl className={`${ui.kvList} ${styles.destinationFacts}`}>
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
                                Open address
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
