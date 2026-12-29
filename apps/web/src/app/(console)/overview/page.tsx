import { AmountLines } from '../../../components/amount-lines';
import { Link } from '../../../components/app-link';
import { BooksBars, BooksVerdict } from '../../../components/books-bars';
import { PlusIcon } from '../../../components/icons';
import { LoadError } from '../../../components/load-error';
import { RefreshButton } from '../../../components/refresh-button';
import { Sender } from '../../../components/sender';
import {
  EmptyState,
  InvoiceStatusBadge,
  PageHeader,
  Panel,
  PanelBody,
  PanelHeader,
  TextLink,
} from '../../../components/ui';
import ui from '../../../components/ui.module.css';
import { formatAmount, formatRelativeTime } from '../../../lib/amount';
import type { Books, OperatorStatus, Overview } from '../../../lib/api-client';
import { formatTotals } from '../../../lib/asset-totals';
import { worstBooks } from '../../../lib/books';
import {
  buildQueryString,
  formatCount,
  paymentAttribution,
  pluralize,
  summarizeIngestion,
} from '../../../lib/console';
import { loadConsoleContext } from '../../../lib/server/console';
import styles from '../pages.module.css';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Overview' };

const FIRST_STEPS = [
  { href: '/customers/new', title: 'Add a customer', copy: 'Who you are collecting from.' },
  { href: '/invoices/new', title: 'Create an invoice', copy: 'The exact amount you expect.' },
  {
    href: '/invoices',
    title: 'Send its checkout link',
    copy: 'Open the invoice and copy it for your customer.',
  },
] as const;

export default async function OverviewPage() {
  const { api, env, assets, readOnly } = await loadConsoleContext();

  let overview: Overview;
  let status: OperatorStatus;
  let mainBooks: Books;
  let moreBooks: Books[];
  try {
    [overview, status, mainBooks, ...moreBooks] = await Promise.all([
      api.getOverview(),
      api.getStatus(),
      api.getBooks(),
      ...assets.more.map(({ contractId }) => api.getBooks(contractId)),
    ]);
  } catch (caught) {
    return <LoadError title="Overview" error={caught} />;
  }

  const nowMs = Date.now();
  const { counts, byAsset, recentPayments, attentionInvoices } = overview;
  const ingestion = summarizeIngestion(status, nowMs);
  const lastPolledAt = ingestion.stream.cursor?.lastPolledAt;
  const worst = worstBooks([mainBooks, ...moreBooks]);
  const worstListed = assets.more.find(({ contractId }) => contractId === worst.assetContractId);
  const isNew = counts.invoices === 0 && counts.payments === 0;

  return (
    <>
      <PageHeader
        title="Overview"
        actions={
          <>
            <RefreshButton />
            {readOnly ? null : (
              <Link href="/invoices/new" className={`${ui.btn} ${ui.btnPrimary}`}>
                <PlusIcon size={16} />
                New invoice
              </Link>
            )}
          </>
        }
      />

      {isNew && !readOnly ? (
        <ol className={styles.firstSteps}>
          {FIRST_STEPS.map(({ href, title, copy }) => (
            <li key={href}>
              <Link href={href} className={styles.firstStep}>
                <strong>{title}</strong>
                <span>{copy}</span>
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <Panel className={styles.booksPanel}>
          <BooksVerdict books={worst} />
          {[mainBooks, ...moreBooks.filter(({ ledger }) => ledger.paymentsMinor !== '0')].map(
            (books) => (
              <BooksBars
                key={books.assetContractId}
                books={books}
                asset={assets.of(books.assetContractId)}
              />
            ),
          )}
          <div>
            <TextLink href={`/books${buildQueryString({ asset: worstListed?.code })}`}>
              Open the books
            </TextLink>
          </div>
        </Panel>
      )}

      <dl className={styles.facts}>
        <div className={styles.fact}>
          <dt>
            <Link href="/invoices">Still to collect</Link>
          </dt>
          <dd className="tnum">
            <AmountLines amounts={formatTotals(byAsset, 'outstandingAmountMinor', assets)} />
          </dd>
          <dd className={styles.factNote}>{pluralize(counts.openInvoices, 'open invoice')}</dd>
        </div>
        <div className={styles.fact}>
          <dt>
            <Link href="/payments?attribution=unmatched">Payments with no owner</Link>
          </dt>
          <dd className="tnum">{formatCount(counts.unmatchedPayments)}</dd>
          <dd className={styles.factNote}>
            {counts.unmatchedPayments === 0
              ? `All ${formatCount(counts.payments)} matched`
              : `Out of ${pluralize(counts.payments, 'payment')}`}
          </dd>
        </div>
        <div className={styles.fact}>
          <dt>
            <Link href="/network">Chain reader</Link>
          </dt>
          <dd className={ingestion.tone === 'danger' ? styles.factDanger : undefined}>
            {ingestion.label}
          </dd>
          <dd className={styles.factNote}>
            {lastPolledAt
              ? `Last read ${formatRelativeTime(lastPolledAt, nowMs)}`
              : 'No read recorded'}
          </dd>
        </div>
      </dl>

      <div className={styles.detailGrid}>
        <Panel>
          <PanelHeader
            title="Latest payments"
            action={<TextLink href="/payments">All payments</TextLink>}
          />
          {recentPayments.length === 0 ? (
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
                    <th>For</th>
                    <th>From</th>
                    <th>When</th>
                    <th className={ui.num}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {recentPayments.map((payment) => (
                    <tr key={payment.eventId}>
                      <td className={ui.cellMain} data-label="For">
                        {paymentAttribution(payment) === 'unmatched' ? (
                          <span className={`${ui.badge} ${ui.attributionUnmatched}`}>No owner</span>
                        ) : (
                          <>
                            <Link
                              href={
                                payment.invoiceId === null
                                  ? `/customers/${payment.customerId ?? ''}`
                                  : `/invoices/${payment.invoiceId}`
                              }
                              className={ui.rowLink}
                            >
                              {payment.invoiceReference ?? payment.customerName}
                            </Link>
                            {payment.invoiceReference === null ? null : (
                              <span className={ui.cellSub}>{payment.customerName}</span>
                            )}
                          </>
                        )}
                      </td>
                      <td data-label="From">
                        <Sender
                          address={payment.fromAddress}
                          cctpReceiverId={env.CCTP_RECEIVER_ID}
                        />
                      </td>
                      <td data-label="When">
                        {formatRelativeTime(payment.eventLedgerClosedAt, nowMs)}
                      </td>
                      <td data-label="Amount" className={`${ui.num} ${ui.cellStrong}`}>
                        {formatAmount(payment.amountMinor, assets.of(payment.assetContractId))}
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
            title="Open invoices"
            action={<TextLink href="/invoices">All invoices</TextLink>}
          />
          {attentionInvoices.length === 0 ? (
            <PanelBody>
              <EmptyState
                title="Nothing outstanding"
                description="Invoices stay here until they are paid in full."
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
                      <span className={`${styles.invoiceListAmount} tnum`}>
                        {formatAmount(
                          invoice.outstandingAmountMinor,
                          assets.of(invoice.assetContractId),
                        )}{' '}
                        due
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
