import { notFound } from 'next/navigation';

import { MuxedAddress } from '../../../../components/address';
import { Link } from '../../../../components/app-link';
import { CopyButton } from '../../../../components/copy-button';
import { ExplorerLink, TransactionLink } from '../../../../components/explorer-link';
import { LoadError } from '../../../../components/load-error';
import { QrCode } from '../../../../components/qr-code';
import { RefreshButton } from '../../../../components/refresh-button';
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
  formatAmount,
  formatDate,
  formatDateTime,
  groupDecimalString,
  truncateMiddle,
} from '../../../../lib/amount';
import { formatTotals, sumByAsset } from '../../../../lib/asset-totals';
import {
  isApiClientError,
  type Customer,
  type Destination,
  type Invoice,
  type Payment,
} from '../../../../lib/api-client';
import { pluralize, sortPaymentsNewest, stellarExpertContractUrl } from '../../../../lib/console';
import { isUuid } from '../../../../lib/ids';
import { loadConsoleContext } from '../../../../lib/server/console';
import styles from '../../pages.module.css';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Payment address' };

export default async function DestinationDetailPage({
  params,
}: {
  readonly params: Promise<{ readonly id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }
  const { api, env, assets } = await loadConsoleContext();

  let destination: Destination;
  let customer: Customer;
  let invoice: Invoice | null;
  let payments: Payment[];
  try {
    // Only the owner has to wait for the address.
    const loading = api.getDestination(id);
    [destination, customer, invoice, payments] = await Promise.all([
      loading,
      loading.then(({ customerId }) => api.getCustomer(customerId)),
      loading.then(({ invoiceId }) => (invoiceId === null ? null : api.getInvoice(invoiceId))),
      api.getPayments({ destinationId: id }),
    ]);
  } catch (caught) {
    if (isApiClientError(caught) && caught.status === 404) {
      notFound();
    }
    return (
      <LoadError
        title="Payment address"
        error={caught}
        back={{ href: '/destinations', label: 'Addresses' }}
      />
    );
  }

  const sortedPayments = sortPaymentsNewest(payments);
  const receivedTotal = formatTotals(sumByAsset(payments), 'amountMinor', assets).join(' + ');

  return (
    <>
      <BackLink href="/destinations">Addresses</BackLink>

      <PageHeader
        title="Payment address"
        description={`Issued ${formatDate(destination.createdAt)} for ${
          invoice ? `invoice ${invoice.reference}` : `customer ${customer.name}`
        }. Give the W… address to the payer.`}
        actions={
          <>
            <RefreshButton />
            <Link
              href={invoice ? `/invoices/${invoice.id}` : `/customers/${customer.id}`}
              className={`${ui.btn} ${ui.btnPrimary}`}
            >
              {invoice ? 'Open invoice' : 'Open customer'}
            </Link>
          </>
        }
      />

      <section className={styles.addressPlaque} aria-label="CAP-84 muxed contract address">
        <div>
          <p className={styles.addressPlaqueLabel}>CAP-84 muxed contract address</p>
          <p className={styles.addressPlaqueValue}>
            <MuxedAddress value={destination.address} />
          </p>
          <div className={styles.addressPlaqueActions}>
            <CopyButton value={destination.address} label="Copy W… address" />
            <ExplorerLink href={stellarExpertContractUrl(destination.contractId)}>
              View treasury contract
            </ExplorerLink>
          </div>
          <div className={styles.plaqueMeta}>
            <div>
              <p className={styles.plaqueMetaLabel}>Muxed ID</p>
              <p className={styles.plaqueMetaValue}>{destination.muxedId}</p>
            </div>
            <div>
              <p className={styles.plaqueMetaLabel}>Treasury contract</p>
              <p className={styles.plaqueMetaValue}>
                {truncateMiddle(destination.contractId, 8, 6)}
              </p>
            </div>
            <div>
              <p className={styles.plaqueMetaLabel}>Network</p>
              <p className={styles.plaqueMetaValue}>Stellar testnet</p>
            </div>
          </div>
        </div>
        <div className={styles.plaqueQr}>
          <QrCode value={destination.address} label="QR code of the payment address" />
        </div>
      </section>

      <div className={styles.detailGrid} style={{ marginTop: '1.1rem' }}>
        <div className={styles.detailStack}>
          {invoice ? (
            <Panel>
              <PanelHeader
                title={`Invoice ${invoice.reference}`}
                subtitle={`For ${customer.name}.`}
                action={<InvoiceStatusBadge status={invoice.status} />}
              />
              <PanelBody>
                <dl
                  className={styles.balanceStats}
                  style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}
                >
                  <div>
                    <dt className={styles.balanceStatLabel}>Expected</dt>
                    <dd className={`${styles.balanceStatValue} tnum`}>
                      {formatAmount(invoice.amountMinor, assets.of(invoice.assetContractId))}
                    </dd>
                  </div>
                  <div>
                    <dt className={styles.balanceStatLabel}>Invoice received</dt>
                    <dd className={`${styles.balanceStatValue} tnum`}>
                      {formatAmount(invoice.paidAmountMinor, assets.of(invoice.assetContractId))}
                    </dd>
                  </div>
                  <div>
                    <dt className={styles.balanceStatLabel}>Outstanding</dt>
                    <dd className={`${styles.balanceStatValue} tnum`}>
                      {formatAmount(
                        invoice.outstandingAmountMinor,
                        assets.of(invoice.assetContractId),
                      )}
                    </dd>
                  </div>
                </dl>
                <div style={{ marginTop: '1rem' }}>
                  <TextLink href={`/invoices/${invoice.id}`}>Open invoice</TextLink>
                </div>
              </PanelBody>
            </Panel>
          ) : (
            <Panel>
              <PanelHeader
                title="Customer account"
                subtitle={`For ${customer.name}, with no invoice.`}
              />
              <PanelBody>
                <p className={styles.panelCopy}>
                  Payments to this address count toward what the customer has paid, but not toward
                  an invoice. To collect an exact amount, issue the address for an invoice instead.
                </p>
                <div>
                  <TextLink href={`/customers/${customer.id}`}>Open customer</TextLink>
                </div>
              </PanelBody>
            </Panel>
          )}

          <Panel>
            <PanelHeader
              title="Payments"
              subtitle={
                sortedPayments.length === 0
                  ? 'No verified transfers have arrived yet.'
                  : `${pluralize(sortedPayments.length, 'payment')}, ${receivedTotal}`
              }
            />
            {sortedPayments.length === 0 ? (
              <PanelBody>
                <EmptyState
                  title="Waiting for the first payment"
                  description="Payments appear here a few seconds after they confirm on Stellar."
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
                    </tr>
                  </thead>
                  <tbody>
                    {sortedPayments.map((payment) => (
                      <tr key={payment.eventId}>
                        <td data-label="Amount" className={`${ui.num} ${ui.cellStrong} tnum`}>
                          {formatAmount(payment.amountMinor, assets.of(payment.assetContractId))}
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
            <PanelHeader title="Details" />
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
                  <dt>Attached to</dt>
                  <dd>
                    {invoice ? (
                      <Link href={`/invoices/${invoice.id}`} className={ui.rowLink}>
                        Invoice {invoice.reference}
                      </Link>
                    ) : (
                      'Customer account'
                    )}
                  </dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Muxed ID</dt>
                  <dd className={styles.kvMono}>{destination.muxedId}</dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Issued</dt>
                  <dd>{formatDateTime(destination.createdAt)}</dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Treasury contract</dt>
                  <dd className={styles.kvStack}>
                    <span className={`${styles.kvMono} mono`}>
                      {truncateMiddle(destination.contractId, 10, 6)}
                    </span>
                    <span className={styles.kvActions}>
                      <CopyButton
                        value={destination.contractId}
                        compact
                        label="Copy treasury contract ID"
                      />
                    </span>
                  </dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Address ID</dt>
                  <dd className={styles.kvStack}>
                    <span className={`${styles.kvMono} mono`}>{destination.id}</span>
                    <span className={styles.kvActions}>
                      <CopyButton value={destination.id} compact label="Copy address ID" />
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
