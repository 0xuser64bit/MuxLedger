import { redirect } from 'next/navigation';

import { Link } from '../../../components/app-link';
import { CopyButton } from '../../../components/copy-button';
import { CustomerFilter } from '../../../components/customer-filter';
import { ExportLink } from '../../../components/export-link';
import { TransactionLink } from '../../../components/explorer-link';
import { LoadError } from '../../../components/load-error';
import { Pagination } from '../../../components/pagination';
import { RefreshButton } from '../../../components/refresh-button';
import { SearchForm } from '../../../components/search-form';
import { Sender } from '../../../components/sender';
import { AttributionBadge, EmptyState, PageHeader, Panel } from '../../../components/ui';
import ui from '../../../components/ui.module.css';
import {
  formatAmount,
  formatDateTime,
  groupDecimalString,
  truncateMiddle,
} from '../../../lib/amount';
import { formatTotals } from '../../../lib/asset-totals';
import {
  type AttributionKind,
  buildPageHref,
  buildQueryString,
  CONSOLE_PAGE_SIZE,
  firstParam,
  formatCount,
  pageRangeLabel,
  parsePageParam,
  paymentAttribution,
  pluralize,
  type SearchParams,
  totalPagesFor,
} from '../../../lib/console';
import { parsePaymentFilters } from '../../../lib/list-filters';
import { loadConsoleContext } from '../../../lib/server/console';
import styles from '../pages.module.css';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Payments' };

type AttributionFilter = 'all' | AttributionKind;

const TABS: readonly { readonly value: AttributionFilter; readonly label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'invoice', label: 'Invoices' },
  { value: 'customer', label: 'Customers' },
  { value: 'unmatched', label: 'No owner' },
];

export default async function PaymentsPage({
  searchParams,
}: {
  readonly searchParams: SearchParams;
}) {
  const { api, env, assets } = await loadConsoleContext();
  const params = await searchParams;
  const queryParams = parsePaymentFilters(params);
  const { attribution, customerId } = queryParams;
  const filter: AttributionFilter = attribution ?? 'all';
  const query = queryParams.q ?? '';
  const requestedPage = parsePageParam(firstParam(params.page));
  const offset = (requestedPage - 1) * CONSOLE_PAGE_SIZE;

  let data;
  let customer;
  try {
    [data, customer] = await Promise.all([
      api.getPaymentsPage({ ...queryParams, limit: CONSOLE_PAGE_SIZE, offset }),
      customerId === undefined ? null : api.getCustomer(customerId),
    ]);
  } catch (caught) {
    return <LoadError title="Payments" error={caught} />;
  }

  const totalPages = totalPagesFor(data.total);
  if (requestedPage > totalPages) {
    redirect(buildPageHref('/payments', queryParams, totalPages));
  }

  const counts = data.counts;
  const filtered = data.items;
  const hasFilters = filter !== 'all' || query.length > 0 || customerId !== undefined;
  const noPaymentsYet = counts.all === 0 && !hasFilters;

  return (
    <>
      <PageHeader
        title="Payments"
        description="Every transfer to an address of yours, read from Stellar and checked against its transaction."
        actions={
          <>
            <RefreshButton />
            {data.total > 0 ? <ExportLink list="payments" query={queryParams} /> : null}
          </>
        }
      />

      <CustomerFilter
        customer={customer}
        allHref={buildPageHref('/payments', { ...queryParams, customerId: undefined }, 1)}
      />

      <div className={styles.toolbar}>
        <nav className={styles.tabs} aria-label="Filter payments by owner">
          {TABS.map((tab) => {
            const active = filter === tab.value;
            return (
              <Link
                key={tab.value}
                href={`/payments${buildQueryString({
                  attribution: tab.value === 'all' ? undefined : tab.value,
                  customerId,
                  q: query.length > 0 ? query : undefined,
                })}`}
                className={`${styles.tab} ${active ? styles.tabActive : ''}`}
                aria-current={active ? 'page' : undefined}
              >
                {tab.label}
                <span className={styles.tabCount}>{formatCount(counts[tab.value])}</span>
              </Link>
            );
          })}
        </nav>

        <SearchForm
          action="/payments"
          label="Search payments"
          placeholder="Hash, sender, invoice or customer"
          query={query}
          filters={{ customerId, attribution: queryParams.attribution }}
        />
      </div>

      {data.total > 0 ? (
        <div className={styles.summaryBar}>
          <span>
            Showing {pageRangeLabel(data.total, data.offset, filtered.length)} of{' '}
            {pluralize(data.total, 'payment')}
          </span>
          <span>
            Matching total{' '}
            <strong>{formatTotals(data.byAsset, 'amountMinor', assets).join(' + ')}</strong>
          </span>
        </div>
      ) : null}

      <Panel>
        <div className={ui.tableWrap}>
          {filtered.length === 0 ? (
            noPaymentsYet ? (
              <EmptyState
                title="No payments yet"
                description="They appear here a few seconds after they confirm on Stellar."
              />
            ) : (
              <EmptyState
                title="No payments match these filters"
                description="Try another filter, or clear the search to see every payment."
                action={
                  <Link href="/payments" className={`${ui.btn} ${ui.btnSecondary}`}>
                    Clear filters
                  </Link>
                }
              />
            )
          ) : (
            <table className={ui.table}>
              <thead>
                <tr>
                  <th className={ui.num}>Amount</th>
                  <th>For</th>
                  <th>From</th>
                  <th>Ledger</th>
                  <th>Transaction</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((payment) => {
                  const kind = paymentAttribution(payment);
                  return (
                    <tr key={payment.eventId}>
                      <td data-label="Amount" className={`${ui.num} ${ui.cellStrong} tnum`}>
                        <div className={ui.cellStack}>
                          {formatAmount(payment.amountMinor, assets.of(payment.assetContractId))}
                          <span className={ui.cellSub}>
                            {payment.refundedAmountMinor === null
                              ? `Muxed ID ${payment.muxedId}`
                              : `${formatAmount(payment.refundedAmountMinor, assets.of(payment.assetContractId))} refunded`}
                          </span>
                        </div>
                      </td>
                      <td data-label="For">
                        <div className={styles.attributionCell}>
                          <AttributionBadge kind={kind} />
                          {kind === 'invoice' &&
                          payment.invoiceId !== null &&
                          payment.invoiceReference !== null ? (
                            <Link href={`/invoices/${payment.invoiceId}`} className={ui.rowLink}>
                              {payment.invoiceReference}
                            </Link>
                          ) : kind === 'customer' &&
                            payment.customerId !== null &&
                            payment.customerName !== null ? (
                            <Link href={`/customers/${payment.customerId}`} className={ui.rowLink}>
                              {payment.customerName}
                            </Link>
                          ) : (
                            <span className={ui.fieldHint}>No address was issued with this ID</span>
                          )}
                        </div>
                      </td>
                      <td data-label="From">
                        <span className={styles.kvActions}>
                          <Sender
                            address={payment.fromAddress}
                            cctpReceiverId={env.CCTP_RECEIVER_ID}
                          />
                          {payment.fromAddress === env.CCTP_RECEIVER_ID ? null : (
                            <CopyButton
                              value={payment.fromAddress}
                              compact
                              label="Copy sender address"
                            />
                          )}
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
                          <TransactionLink hash={payment.txHash} />
                          <span className={`${ui.cellSub} mono`} title={payment.eventId}>
                            Event {truncateMiddle(payment.eventId, 8, 6)}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </Panel>

      <Pagination
        page={requestedPage}
        total={data.total}
        limit={CONSOLE_PAGE_SIZE}
        basePath="/payments"
        query={queryParams}
      />
    </>
  );
}
