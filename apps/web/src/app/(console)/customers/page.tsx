import { redirect } from 'next/navigation';

import { Link } from '../../../components/app-link';
import { ChevronRightIcon, PlusIcon, SearchIcon } from '../../../components/icons';
import { Pagination } from '../../../components/pagination';
import { RefreshButton } from '../../../components/refresh-button';
import { EmptyState, ErrorPanel, PageHeader, Panel, ui } from '../../../components/ui';
import { formatAmount, formatDate } from '../../../lib/amount';
import {
  CONSOLE_PAGE_SIZE,
  buildPageHref,
  pageRangeLabel,
  parsePageParam,
  pluralize,
  totalPagesFor,
} from '../../../lib/console';
import { loadConsoleContext, safePageError } from '../../../lib/server/console';
import styles from '../pages.module.css';

export const dynamic = 'force-dynamic';

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function CustomersPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { api, asset, readOnly } = await loadConsoleContext();
  const params = await searchParams;
  const query = (firstParam(params.q) ?? '').trim().slice(0, 100);
  const requestedPage = parsePageParam(firstParam(params.page));
  const offset = (requestedPage - 1) * CONSOLE_PAGE_SIZE;

  let data;
  try {
    data = await api.getCustomersPage({
      ...(query.length > 0 ? { q: query } : {}),
      limit: CONSOLE_PAGE_SIZE,
      offset,
    });
  } catch (caught) {
    return (
      <>
        <PageHeader title="Customers" />
        <ErrorPanel message={safePageError(caught)} action={<RefreshButton />} />
      </>
    );
  }

  const totalPages = totalPagesFor(data.total);
  const queryParams = { q: query.length > 0 ? query : undefined };
  if (requestedPage > totalPages) {
    redirect(buildPageHref('/customers', queryParams, totalPages));
  }

  return (
    <>
      <PageHeader
        title="Customers"
        description="Businesses and people whose invoices and destinations are attributed in this ledger."
        actions={
          <>
            <RefreshButton />
            {readOnly ? null : (
              <Link href="/customers/new" className={`${ui.btn} ${ui.btnPrimary ?? ''}`}>
                <PlusIcon size={16} />
                New customer
              </Link>
            )}
          </>
        }
      />

      <div className={styles.toolbar}>
        <form method="get" action="/customers" className={styles.searchForm} role="search">
          <div className={styles.searchWrap}>
            <SearchIcon size={16} className={styles.searchIcon} />
            <input
              key={query}
              type="search"
              name="q"
              defaultValue={query}
              className={styles.searchInput}
              placeholder="Search name or external reference"
              aria-label="Search customers"
              maxLength={100}
            />
          </div>
          <button
            type="submit"
            className={`${ui.btn} ${ui.btnSecondary ?? ''} ${ui.btnSmall ?? ''}`}
          >
            Search
          </button>
          {query.length > 0 ? (
            <Link
              href="/customers"
              className={`${ui.btn} ${ui.btnGhost ?? ''} ${ui.btnSmall ?? ''}`}
            >
              Clear
            </Link>
          ) : null}
        </form>
      </div>

      {data.total > 0 ? (
        <div className={styles.summaryBar}>
          <span>
            Showing {pageRangeLabel(data.total, data.offset, data.items.length)} of{' '}
            {pluralize(data.total, 'customer')}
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
          {data.items.length === 0 ? (
            query.length > 0 ? (
              <EmptyState
                title="No customers match this search"
                description="Check the spelling or clear the search to see every customer."
                action={
                  <Link href="/customers" className={`${ui.btn} ${ui.btnSecondary ?? ''}`}>
                    Clear search
                  </Link>
                }
              />
            ) : (
              <EmptyState
                title="No customers yet"
                description="Add the customer you are invoicing. You can store your CRM or billing reference alongside the name."
                action={
                  readOnly ? undefined : (
                    <Link href="/customers/new" className={`${ui.btn} ${ui.btnPrimary ?? ''}`}>
                      <PlusIcon size={16} />
                      New customer
                    </Link>
                  )
                }
              />
            )
          ) : (
            <table className={ui.table}>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th className={ui.num}>Invoices</th>
                  <th className={ui.num}>Received</th>
                  <th className={ui.num}>Outstanding</th>
                  <th>Added</th>
                  <th>
                    <span className="srOnly">Open customer</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((customer) => (
                  <tr key={customer.id}>
                    <td className={ui.cellMain} data-label="Customer">
                      <Link href={`/customers/${customer.id}`} className={ui.rowLink}>
                        {customer.name}
                      </Link>
                      <span className={ui.cellSub}>
                        {customer.externalRef ?? 'No external reference'}
                      </span>
                    </td>
                    <td data-label="Invoices" className={`${ui.num} tnum`}>
                      {customer.invoiceCount}
                    </td>
                    <td data-label="Received" className={`${ui.num} tnum`}>
                      {formatAmount(customer.receivedAmountMinor, asset)}
                    </td>
                    <td data-label="Outstanding" className={`${ui.num} ${ui.cellStrong} tnum`}>
                      {formatAmount(customer.outstandingAmountMinor, asset)}
                    </td>
                    <td data-label="Added">{formatDate(customer.createdAt)}</td>
                    <td className={ui.cellActions} data-label="">
                      <Link
                        href={`/customers/${customer.id}`}
                        aria-label={`Open customer ${customer.name}`}
                        className={ui.mutedText}
                      >
                        <ChevronRightIcon size={17} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Panel>

      <Pagination
        page={requestedPage}
        total={data.total}
        limit={CONSOLE_PAGE_SIZE}
        basePath="/customers"
        query={queryParams}
      />
    </>
  );
}
