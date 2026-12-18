import Link from 'next/link';

import { ChevronRightIcon, PlusIcon, SearchIcon } from '../../../components/icons';
import { RefreshButton } from '../../../components/refresh-button';
import { EmptyState, ErrorPanel, PageHeader, Panel, ui } from '../../../components/ui';
import { formatAmount, formatDate, sumDecimalStrings } from '../../../lib/amount';
import { buildQueryString, pluralize, sortByCreatedAtDesc } from '../../../lib/console';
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
  const { api, asset } = await loadConsoleContext();
  const params = await searchParams;
  const query = (firstParam(params.q) ?? '').trim().slice(0, 100);

  let customers;
  let invoices;
  try {
    [customers, invoices] = await Promise.all([api.getCustomers(), api.getInvoices()]);
  } catch (caught) {
    return (
      <>
        <PageHeader title="Customers" />
        <ErrorPanel message={safePageError(caught)} action={<RefreshButton />} />
      </>
    );
  }

  const statsByCustomer = new Map<
    string,
    { invoiceCount: number; received: string[]; outstanding: string[] }
  >();
  for (const invoice of invoices) {
    const current = statsByCustomer.get(invoice.customerId) ?? {
      invoiceCount: 0,
      received: [],
      outstanding: [],
    };
    current.invoiceCount += 1;
    current.received.push(invoice.paidAmountMinor);
    current.outstanding.push(invoice.outstandingAmountMinor);
    statsByCustomer.set(invoice.customerId, current);
  }

  const sorted = sortByCreatedAtDesc(customers);
  const normalizedQuery = query.toLowerCase();
  const filtered = sorted.filter((customer) => {
    if (normalizedQuery.length === 0) {
      return true;
    }
    return (
      customer.name.toLowerCase().includes(normalizedQuery) ||
      (customer.externalRef ?? '').toLowerCase().includes(normalizedQuery)
    );
  });

  const totalReceived = sumDecimalStrings(
    customers.flatMap((customer) => statsByCustomer.get(customer.id)?.received ?? []),
  );
  const totalOutstanding = sumDecimalStrings(
    customers.flatMap((customer) => statsByCustomer.get(customer.id)?.outstanding ?? []),
  );

  return (
    <>
      <PageHeader
        title="Customers"
        description="Businesses and people whose invoices and destinations are attributed in this ledger."
        actions={
          <>
            <RefreshButton />
            <Link href="/customers/new" className={`${ui.btn} ${ui.btnPrimary ?? ''}`}>
              <PlusIcon size={16} />
              New customer
            </Link>
          </>
        }
      />

      <div className={styles.toolbar}>
        <form method="get" action="/customers" className={styles.searchForm} role="search">
          <div className={styles.searchWrap}>
            <SearchIcon size={16} className={styles.searchIcon} />
            <input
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

      {customers.length > 0 ? (
        <div className={styles.summaryBar}>
          <span>
            Showing {filtered.length} of {pluralize(customers.length, 'customer')}
          </span>
          <span>
            Received <strong>{formatAmount(totalReceived, asset)}</strong>
          </span>
          <span>
            Outstanding <strong>{formatAmount(totalOutstanding, asset)}</strong>
          </span>
        </div>
      ) : null}

      <Panel>
        <div className={ui.tableWrap}>
          {customers.length === 0 ? (
            <EmptyState
              title="No customers yet"
              description="Add the customer you are invoicing. You can store your CRM or billing reference alongside the name."
              action={
                <Link href="/customers/new" className={`${ui.btn} ${ui.btnPrimary ?? ''}`}>
                  <PlusIcon size={16} />
                  New customer
                </Link>
              }
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              title="No customers match this search"
              description="Check the spelling or clear the search to see every customer."
              action={
                <Link
                  href={`/customers${buildQueryString({})}`}
                  className={`${ui.btn} ${ui.btnSecondary ?? ''}`}
                >
                  Clear search
                </Link>
              }
            />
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
                {filtered.map((customer) => {
                  const stats = statsByCustomer.get(customer.id);
                  return (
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
                        {stats?.invoiceCount ?? 0}
                      </td>
                      <td data-label="Received" className={`${ui.num} tnum`}>
                        {formatAmount(sumDecimalStrings(stats?.received ?? []), asset)}
                      </td>
                      <td data-label="Outstanding" className={`${ui.num} ${ui.cellStrong} tnum`}>
                        {formatAmount(sumDecimalStrings(stats?.outstanding ?? []), asset)}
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
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </Panel>
    </>
  );
}
