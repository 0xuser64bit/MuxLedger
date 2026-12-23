import { redirect } from 'next/navigation';

import { Link } from '../../../components/app-link';
import { CustomerFilter } from '../../../components/customer-filter';
import { ChevronRightIcon, PlusIcon } from '../../../components/icons';
import { LoadError } from '../../../components/load-error';
import { Pagination } from '../../../components/pagination';
import { RefreshButton } from '../../../components/refresh-button';
import { SearchForm } from '../../../components/search-form';
import { EmptyState, InvoiceStatusBadge, PageHeader, Panel } from '../../../components/ui';
import ui from '../../../components/ui.module.css';
import {
  formatAmount,
  formatDate,
  paymentProgressLabel,
  paymentProgressPercent,
} from '../../../lib/amount';
import type { InvoiceStatus } from '../../../lib/api-client';
import {
  buildPageHref,
  buildQueryString,
  CONSOLE_PAGE_SIZE,
  firstParam,
  formatCount,
  pageRangeLabel,
  parsePageParam,
  pluralize,
  type SearchParams,
  totalPagesFor,
} from '../../../lib/console';
import { uuidParam } from '../../../lib/ids';
import { loadConsoleContext } from '../../../lib/server/console';
import styles from '../pages.module.css';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Invoices' };

const STATUS_TABS: readonly {
  readonly value: InvoiceStatus | 'all';
  readonly label: string;
}[] = [
  { value: 'all', label: 'All' },
  { value: 'unpaid', label: 'Unpaid' },
  { value: 'partial', label: 'Partial' },
  { value: 'paid', label: 'Paid' },
  { value: 'overpaid', label: 'Overpaid' },
];

function isInvoiceStatus(value: string | undefined): value is InvoiceStatus {
  return value === 'unpaid' || value === 'partial' || value === 'paid' || value === 'overpaid';
}

export default async function InvoicesPage({
  searchParams,
}: {
  readonly searchParams: SearchParams;
}) {
  const { api, asset, readOnly } = await loadConsoleContext();
  const params = await searchParams;
  const rawStatus = firstParam(params.status);
  const statusFilter: InvoiceStatus | 'all' = isInvoiceStatus(rawStatus) ? rawStatus : 'all';
  const query = (firstParam(params.q) ?? '').trim().slice(0, 100);
  const customerId = uuidParam(params.customerId);
  const requestedPage = parsePageParam(firstParam(params.page));
  const offset = (requestedPage - 1) * CONSOLE_PAGE_SIZE;

  let data;
  let customer;
  try {
    [data, customer] = await Promise.all([
      api.getInvoicesPage({
        ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
        customerId,
        ...(query.length > 0 ? { q: query } : {}),
        limit: CONSOLE_PAGE_SIZE,
        offset,
      }),
      customerId === undefined ? null : api.getCustomer(customerId),
    ]);
  } catch (caught) {
    return <LoadError title="Invoices" error={caught} />;
  }

  const totalPages = totalPagesFor(data.total);
  const queryParams = {
    customerId,
    status: statusFilter !== 'all' ? statusFilter : undefined,
    q: query.length > 0 ? query : undefined,
  };
  if (requestedPage > totalPages) {
    redirect(buildPageHref('/invoices', queryParams, totalPages));
  }

  const counts = data.counts;
  const filtered = data.items;
  const hasFilters = statusFilter !== 'all' || query.length > 0 || customerId !== undefined;
  const hasAnyInvoices = counts.all > 0 || hasFilters;

  return (
    <>
      <PageHeader
        title="Invoices"
        description="Status comes from the payments that arrived. Nobody marks an invoice paid by hand."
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

      <CustomerFilter
        customer={customer}
        allHref={buildPageHref('/invoices', { ...queryParams, customerId: undefined }, 1)}
      />

      <div className={styles.toolbar}>
        <nav className={styles.tabs} aria-label="Filter invoices by status">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.value;
            return (
              <Link
                key={tab.value}
                href={`/invoices${buildQueryString({
                  status: tab.value === 'all' ? undefined : tab.value,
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
          action="/invoices"
          label="Search invoices"
          placeholder="Search reference or customer"
          query={query}
          filters={{ customerId, status: queryParams.status }}
        />
      </div>

      {data.total > 0 ? (
        <div className={styles.summaryBar}>
          <span>
            Showing {pageRangeLabel(data.total, data.offset, filtered.length)} of{' '}
            {pluralize(data.total, 'invoice')}
          </span>
          <span>
            Expected <strong>{formatAmount(data.totals.expectedAmountMinor, asset)}</strong>
          </span>
          <span>
            Received <strong>{formatAmount(data.totals.receivedAmountMinor, asset)}</strong>
          </span>
          <span>
            Outstanding <strong>{formatAmount(data.totals.outstandingAmountMinor, asset)}</strong>
          </span>
        </div>
      ) : null}

      <Panel>
        <div className={ui.tableWrap}>
          {filtered.length === 0 ? (
            !hasFilters && !hasAnyInvoices ? (
              <EmptyState
                title="No invoices yet"
                description="Create one with the exact amount you expect, then send its checkout link."
                action={
                  readOnly ? undefined : (
                    <Link href="/invoices/new" className={`${ui.btn} ${ui.btnPrimary}`}>
                      <PlusIcon size={16} />
                      New invoice
                    </Link>
                  )
                }
              />
            ) : (
              <EmptyState
                title="No invoices match these filters"
                description="Try a different status, or clear the search to see every invoice."
                action={
                  <Link href="/invoices" className={`${ui.btn} ${ui.btnSecondary}`}>
                    Clear filters
                  </Link>
                }
              />
            )
          ) : (
            <table className={ui.table}>
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Customer</th>
                  <th>Status</th>
                  <th className={ui.num}>Expected</th>
                  <th className={ui.num}>Received</th>
                  <th className={ui.num}>Outstanding</th>
                  <th className={ui.wideOnly}>Progress</th>
                  <th className={ui.repeatsLink}>
                    <span className="srOnly">Open invoice</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((invoice) => {
                  const percent = paymentProgressPercent(
                    invoice.paidAmountMinor,
                    invoice.amountMinor,
                  );
                  return (
                    <tr key={invoice.id}>
                      <td className={ui.cellMain} data-label="Invoice">
                        <Link href={`/invoices/${invoice.id}`} className={ui.rowLink}>
                          {invoice.reference}
                        </Link>
                        <span className={ui.cellSub}>{formatDate(invoice.createdAt)}</span>
                      </td>
                      <td data-label="Customer">
                        <Link href={`/customers/${invoice.customerId}`} className={ui.rowLink}>
                          {invoice.customerName}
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
                      <td data-label="Progress" className={ui.wideOnly}>
                        <div className={styles.progressCell}>
                          <div className={styles.miniTrack}>
                            {invoice.status === 'unpaid' ? null : (
                              <div className={styles.miniFill} style={{ width: `${percent}%` }} />
                            )}
                          </div>
                          <span className={styles.progressLabel}>
                            {paymentProgressLabel(invoice.paidAmountMinor, invoice.amountMinor)}
                          </span>
                        </div>
                      </td>
                      <td className={`${ui.cellActions} ${ui.repeatsLink}`} data-label="">
                        <Link
                          href={`/invoices/${invoice.id}`}
                          aria-label={`Open invoice ${invoice.reference}`}
                          className={ui.mutedText}
                        >
                          <ChevronRightIcon size={17} />
                        </Link>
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
        basePath="/invoices"
        query={queryParams}
      />
    </>
  );
}
