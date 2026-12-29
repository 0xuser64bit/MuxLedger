import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';

import { MuxedAddress } from '../../../../components/address';
import { AmountLines } from '../../../../components/amount-lines';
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
  TextLink,
} from '../../../../components/ui';
import ui from '../../../../components/ui.module.css';
import { formatAmount, formatDateTime, groupDecimalString } from '../../../../lib/amount';
import { formatTotals } from '../../../../lib/asset-totals';
import {
  isApiClientError,
  type CustomerSummary,
  type DestinationsPage,
  type InvoicesPage,
  type PaymentsPage,
} from '../../../../lib/api-client';
import {
  buildQueryString,
  formatCount,
  paymentAttribution,
  pluralize,
} from '../../../../lib/console';
import { isUuid } from '../../../../lib/ids';
import { loadConsoleContext } from '../../../../lib/server/console';
import styles from '../../pages.module.css';

export const dynamic = 'force-dynamic';

interface PageProps {
  readonly params: Promise<{ readonly id: string }>;
}

/** Shared by the title and the page, so the customer is requested once. */
const loadCustomer = cache(async (id: string) =>
  (await loadConsoleContext()).api.getCustomerSummary(id),
);

/** Rows shown per list. The rest are behind its "View all" link. */
const PREVIEW_ROWS = 10;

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
  const { api, assets, readOnly } = await loadConsoleContext();

  let customer: CustomerSummary;
  let invoices: InvoicesPage;
  let destinations: DestinationsPage;
  let payments: PaymentsPage;
  try {
    [customer, invoices, destinations, payments] = await Promise.all([
      loadCustomer(id),
      api.getInvoicesPage({ customerId: id, limit: PREVIEW_ROWS }),
      api.getDestinationsPage({ customerId: id, limit: PREVIEW_ROWS }),
      api.getPaymentsPage({ customerId: id, limit: PREVIEW_ROWS }),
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

  const customerAccountPayments = payments.counts.customer;
  const viewAll = (path: string, page: { readonly total: number }) =>
    page.total > PREVIEW_ROWS ? (
      <TextLink href={`${path}${buildQueryString({ customerId: id })}`}>
        All {formatCount(page.total)}
      </TextLink>
    ) : undefined;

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
          <p className={styles.statValue}>{formatCount(invoices.total)}</p>
          <p className={styles.statSub}>{pluralize(destinations.total, 'address', 'addresses')}</p>
        </div>
        <div className={styles.statBox}>
          <p className={styles.statLabel}>Total expected</p>
          <p className={`${styles.statValue} tnum`}>
            <AmountLines amounts={formatTotals(invoices.byAsset, 'expectedAmountMinor', assets)} />
          </p>
        </div>
        <div className={styles.statBox}>
          <p className={styles.statLabel}>Received</p>
          <p className={`${styles.statValue} tnum`}>
            <AmountLines amounts={formatTotals(customer.byAsset, 'receivedAmountMinor', assets)} />
          </p>
          {customerAccountPayments > 0 ? (
            <p className={styles.statSub}>
              {pluralize(customerAccountPayments, 'payment')} without an invoice
            </p>
          ) : null}
        </div>
        <div className={styles.statBox}>
          <p className={styles.statLabel}>Outstanding</p>
          <p className={`${styles.statValue} tnum`}>
            <AmountLines
              amounts={formatTotals(customer.byAsset, 'outstandingAmountMinor', assets)}
            />
          </p>
        </div>
      </div>

      <div className={styles.detailGrid}>
        <div className={styles.detailStack}>
          <Panel>
            <PanelHeader
              title="Invoices"
              subtitle={`${pluralize(invoices.total, 'invoice')} for this customer.`}
              action={viewAll('/invoices', invoices)}
            />
            {invoices.total === 0 ? (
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
                    {invoices.items.map((invoice) => (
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
                          {formatAmount(invoice.amountMinor, assets.of(invoice.assetContractId))}
                        </td>
                        <td data-label="Received" className={`${ui.num} tnum`}>
                          {formatAmount(
                            invoice.paidAmountMinor,
                            assets.of(invoice.assetContractId),
                          )}
                        </td>
                        <td data-label="Outstanding" className={`${ui.num} ${ui.cellStrong} tnum`}>
                          {formatAmount(
                            invoice.outstandingAmountMinor,
                            assets.of(invoice.assetContractId),
                          )}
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
              action={viewAll('/payments', payments)}
            />
            {payments.total === 0 ? (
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
                    {payments.items.map((payment) => {
                      const kind = paymentAttribution(payment);
                      return (
                        <tr key={payment.eventId}>
                          <td data-label="Amount" className={`${ui.num} ${ui.cellStrong} tnum`}>
                            {formatAmount(payment.amountMinor, assets.of(payment.assetContractId))}
                          </td>
                          <td data-label="For">
                            {kind === 'invoice' ? (
                              <Link href={`/invoices/${payment.invoiceId}`} className={ui.rowLink}>
                                {payment.invoiceReference}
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
            <PanelHeader
              title="Addresses"
              subtitle="Every address issued for this customer."
              action={viewAll('/destinations', destinations)}
            />
            <PanelBody>
              {destinations.total === 0 ? (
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
                  {destinations.items.map((destination) => (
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
                            {destination.invoiceId !== null ? (
                              <Link
                                href={`/invoices/${destination.invoiceId}`}
                                className={ui.rowLink}
                              >
                                {destination.invoiceReference}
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
                  ))}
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
