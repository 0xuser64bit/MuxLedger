import { Link } from '../../../../components/app-link';
import { notFound } from 'next/navigation';
import { renderSVG } from 'uqr';

import { CopyButton } from '../../../../components/copy-button';
import { ChevronLeftIcon, ExternalLinkIcon, ShieldIcon } from '../../../../components/icons';
import { RefreshButton } from '../../../../components/refresh-button';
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
} from '../../../../components/ui';
import {
  formatAmount,
  formatDate,
  formatDateTime,
  groupDecimalString,
  sumDecimalStrings,
  truncateMiddle,
} from '../../../../lib/amount';
import {
  isApiClientError,
  type Customer,
  type Destination,
  type Invoice,
  type Payment,
} from '../../../../lib/api-client';
import {
  sortPaymentsNewest,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
} from '../../../../lib/console';
import { isUuid } from '../../../../lib/ids';
import { loadConsoleContext, safePageError } from '../../../../lib/server/console';
import styles from '../../pages.module.css';

export const dynamic = 'force-dynamic';

export default async function DestinationDetailPage({
  params,
}: {
  readonly params: Promise<{ readonly id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }
  const { api, asset, readOnly } = await loadConsoleContext();

  let destination: Destination;
  try {
    destination = await api.getDestination(id);
  } catch (caught) {
    if (isApiClientError(caught) && caught.status === 404) {
      notFound();
    }
    return (
      <>
        <Link href="/destinations" className={ui.backLink}>
          <ChevronLeftIcon size={14} />
          Destinations
        </Link>
        <PageHeader title="Payment destination" />
        <ErrorPanel message={safePageError(caught)} action={<RefreshButton />} />
      </>
    );
  }

  let customer: Customer;
  let invoice: Invoice | null;
  let payments: Payment[];
  try {
    [customer, invoice, payments] = await Promise.all([
      api.getCustomer(destination.customerId),
      destination.invoiceId !== null
        ? api.getInvoice(destination.invoiceId)
        : Promise.resolve(null),
      api.getPayments({ destinationId: destination.id }),
    ]);
  } catch (caught) {
    return (
      <>
        <Link href="/destinations" className={ui.backLink}>
          <ChevronLeftIcon size={14} />
          Destinations
        </Link>
        <PageHeader title="Payment destination" />
        <ErrorPanel message={safePageError(caught)} action={<RefreshButton />} />
      </>
    );
  }

  const sortedPayments = sortPaymentsNewest(payments);
  const receivedTotal = sumDecimalStrings(payments.map((payment) => payment.amountMinor));

  return (
    <>
      <div className={styles.backLinkWrap}>
        <Link href="/destinations" className={ui.backLink}>
          <ChevronLeftIcon size={14} />
          Destinations
        </Link>
      </div>

      <PageHeader
        title="Payment destination"
        description={`Issued ${formatDate(destination.createdAt)} for ${
          invoice ? `invoice ${invoice.reference}` : `customer ${customer.name}`
        }. Share the W… address with the payer.`}
        actions={
          <>
            <RefreshButton />
            <Link
              href={invoice ? `/invoices/${invoice.id}` : `/customers/${customer.id}`}
              className={`${ui.btn} ${ui.btnPrimary ?? ''}`}
            >
              {invoice ? 'Open invoice' : 'Open customer'}
            </Link>
          </>
        }
      />

      <section className={styles.addressPlaque} aria-label="CAP-84 muxed contract address">
        <div>
          <p className={styles.addressPlaqueLabel}>CAP-84 muxed contract address</p>
          <p className={styles.addressPlaqueValue}>{destination.address}</p>
          <div className={styles.addressPlaqueActions}>
            <span className={styles.plaqueCopy}>
              <CopyButton value={destination.address} label="Copy W… address" />
            </span>
            <a
              href={stellarExpertContractUrl(destination.contractId)}
              target="_blank"
              rel="noreferrer noopener"
              className={styles.plaqueLink}
            >
              View pooled contract
              <ExternalLinkIcon size={13} />
              <span className="srOnly"> (opens on Stellar Expert in a new tab)</span>
            </a>
          </div>
          <div className={styles.plaqueMeta}>
            <div>
              <p className={styles.plaqueMetaLabel}>Muxed ID</p>
              <p className={styles.plaqueMetaValue}>{destination.muxedId}</p>
            </div>
            <div>
              <p className={styles.plaqueMetaLabel}>Pooled contract</p>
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
        <div
          className={styles.plaqueQr}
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
      </section>

      <div className={styles.detailGrid} style={{ marginTop: '1.1rem' }}>
        <div className={styles.detailStack}>
          {invoice ? (
            <Panel>
              <PanelHeader
                title={`Invoice ${invoice.reference}`}
                subtitle={`Attributed to ${customer.name}.`}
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
                      {formatAmount(invoice.amountMinor, asset)}
                    </dd>
                  </div>
                  <div>
                    <dt className={styles.balanceStatLabel}>Invoice received</dt>
                    <dd className={`${styles.balanceStatValue} tnum`}>
                      {formatAmount(invoice.paidAmountMinor, asset)}
                    </dd>
                  </div>
                  <div>
                    <dt className={styles.balanceStatLabel}>Outstanding</dt>
                    <dd className={`${styles.balanceStatValue} tnum`}>
                      {formatAmount(invoice.outstandingAmountMinor, asset)}
                    </dd>
                  </div>
                </dl>
                <div style={{ marginTop: '1rem' }}>
                  <TextLink href={`/invoices/${invoice.id}`}>Open invoice reconciliation</TextLink>
                </div>
              </PanelBody>
            </Panel>
          ) : (
            <Panel>
              <PanelHeader
                title="Customer account destination"
                subtitle={`Attributed directly to ${customer.name}, not to an invoice.`}
              />
              <PanelBody>
                <p className={ui.mutedText} style={{ fontSize: '0.85rem', lineHeight: 1.6 }}>
                  Payments to this destination count toward this customer&apos;s received total but
                  do not settle any invoice. Create an invoice-linked destination when a payment
                  should reconcile an expected amount.
                </p>
                <div style={{ marginTop: '0.9rem' }}>
                  <TextLink href={`/customers/${customer.id}`}>Open customer</TextLink>
                </div>
              </PanelBody>
            </Panel>
          )}

          <Panel>
            <PanelHeader
              title="Verified payments to this destination"
              subtitle={
                sortedPayments.length === 0
                  ? 'No verified transfers have arrived yet.'
                  : `${sortedPayments.length} verified transfer${sortedPayments.length === 1 ? '' : 's'} · ${formatAmount(receivedTotal, asset)}`
              }
            />
            {sortedPayments.length === 0 ? (
              <PanelBody>
                <EmptyState
                  title="Waiting for the first payment"
                  description="Send the supported testnet asset to this W… address. The worker verifies the SAC transfer event and records it here."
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
                          {formatAmount(payment.amountMinor, asset)}
                        </td>
                        <td data-label="From">
                          <span className={ui.cellMono} title={payment.fromAddress}>
                            {payment.fromAddress.slice(0, 8)}…{payment.fromAddress.slice(-6)}
                          </span>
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
                            <span className="srOnly"> (opens on Stellar Expert in a new tab)</span>
                          </a>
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
            <PanelHeader title="Destination details" />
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
                  <dt>Pooled contract</dt>
                  <dd className={styles.kvStack}>
                    <span className={`${styles.kvMono} mono`}>
                      {truncateMiddle(destination.contractId, 10, 6)}
                    </span>
                    <span className={styles.kvActions}>
                      <CopyButton
                        value={destination.contractId}
                        compact
                        label="Copy pooled contract ID"
                      />
                    </span>
                  </dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Destination ID</dt>
                  <dd className={styles.kvStack}>
                    <span className={`${styles.kvMono} mono`}>{destination.id}</span>
                    <span className={styles.kvActions}>
                      <CopyButton value={destination.id} compact label="Copy destination ID" />
                    </span>
                  </dd>
                </div>
              </dl>
            </PanelBody>
          </Panel>

          <div className={styles.infoCard}>
            <h2 className={styles.infoTitle}>How this address works</h2>
            <ul className={styles.infoList}>
              <li>
                <ShieldIcon size={15} />
                <span>
                  The W… address encodes the pooled contract and uint64 muxed ID{' '}
                  {destination.muxedId}. It has no separate on-chain account or balance.
                </span>
              </li>
              <li>
                <ShieldIcon size={15} />
                <span>
                  A payer invokes the asset&apos;s SAC transfer to this address. The SAC credits the
                  pooled contract and reports the muxed ID in event data.
                </span>
              </li>
              <li>
                <ShieldIcon size={15} />
                <span>
                  The worker verifies the event and successful transaction before recording the
                  payment. Duplicate delivery is harmless.
                </span>
              </li>
            </ul>
            {readOnly ? null : (
              <div style={{ marginTop: '0.9rem' }}>
                <TextLink
                  href={
                    invoice
                      ? `/destinations/new?invoiceId=${invoice.id}`
                      : `/destinations/new?customerId=${customer.id}`
                  }
                >
                  Issue another destination
                </TextLink>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
