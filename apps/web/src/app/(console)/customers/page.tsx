import { redirect } from 'next/navigation';

import { AmountLines } from '../../../components/amount-lines';
import { Link } from '../../../components/app-link';
import { ChevronRightIcon, PlusIcon } from '../../../components/icons';
import { LoadError } from '../../../components/load-error';
import { Pagination } from '../../../components/pagination';
import { RefreshButton } from '../../../components/refresh-button';
import { SearchForm } from '../../../components/search-form';
import { EmptyState, PageHeader, Panel } from '../../../components/ui';
import ui from '../../../components/ui.module.css';
import { formatDate } from '../../../lib/amount';
import { formatTotals } from '../../../lib/asset-totals';
import {
  buildPageHref,
  CONSOLE_PAGE_SIZE,
  firstParam,
  formatCount,
  pageRangeLabel,
  parsePageParam,
  pluralize,
  type SearchParams,
  totalPagesFor,
} from '../../../lib/console';
import { loadConsoleContext } from '../../../lib/server/console';
import styles from '../pages.module.css';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Customers' };

export default async function CustomersPage({
  searchParams,
}: {
  readonly searchParams: SearchParams;
}) {
  const { api, assets, readOnly } = await loadConsoleContext();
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
    return <LoadError title="Customers" error={caught} />;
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
        description="Who you bill, and what they still owe."
        actions={
          <>
            <RefreshButton />
            {readOnly ? null : (
              <Link href="/customers/new" className={`${ui.btn} ${ui.btnPrimary}`}>
                <PlusIcon size={16} />
                New customer
              </Link>
            )}
          </>
        }
      />

      <div className={styles.toolbar}>
        <SearchForm
          action="/customers"
          label="Search customers"
          placeholder="Search name or external reference"
          query={query}
        />
      </div>

      {data.total > 0 ? (
        <div className={styles.summaryBar}>
          <span>
            Showing {pageRangeLabel(data.total, data.offset, data.items.length)} of{' '}
            {pluralize(data.total, 'customer')}
          </span>
          <span>
            Received{' '}
            <strong>{formatTotals(data.byAsset, 'receivedAmountMinor', assets).join(' + ')}</strong>
          </span>
          <span>
            Outstanding{' '}
            <strong>
              {formatTotals(data.byAsset, 'outstandingAmountMinor', assets).join(' + ')}
            </strong>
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
                  <Link href="/customers" className={`${ui.btn} ${ui.btnSecondary}`}>
                    Clear search
                  </Link>
                }
              />
            ) : (
              <EmptyState
                title="No customers yet"
                description="Add who you are billing. You can keep your own reference next to the name."
                action={
                  readOnly ? undefined : (
                    <Link href="/customers/new" className={`${ui.btn} ${ui.btnPrimary}`}>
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
                  <th className={ui.wideOnly}>Added</th>
                  <th className={ui.repeatsLink}>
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
                      {formatCount(customer.invoiceCount)}
                    </td>
                    <td data-label="Received" className={`${ui.num} tnum`}>
                      <AmountLines
                        amounts={formatTotals(customer.byAsset, 'receivedAmountMinor', assets)}
                      />
                    </td>
                    <td data-label="Outstanding" className={`${ui.num} ${ui.cellStrong} tnum`}>
                      <AmountLines
                        amounts={formatTotals(customer.byAsset, 'outstandingAmountMinor', assets)}
                      />
                    </td>
                    <td data-label="Added" className={ui.wideOnly}>
                      {formatDate(customer.createdAt)}
                    </td>
                    <td className={`${ui.cellActions} ${ui.repeatsLink}`} data-label="">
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
