import Link from 'next/link';

import { ChevronRightIcon, PlusIcon, SearchIcon } from '../../../components/icons';
import { RefreshButton } from '../../../components/refresh-button';
import {
  EmptyState,
  ErrorPanel,
  InvoiceStatusBadge,
  PageHeader,
  Panel,
  ui,
} from '../../../components/ui';
import {
  formatAmount,
  formatDate,
  paymentProgressPercent,
  sumDecimalStrings,
} from '../../../lib/amount';
import type { InvoiceStatus } from '../../../lib/api-client';
import { buildQueryString, pluralize, sortByCreatedAtDesc } from '../../../lib/console';
import { loadConsoleContext, safePageError } from '../../../lib/server/console';
import styles from '../pages.module.css';

export const dynamic = 'force-dynamic';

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

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function InvoicesPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { api, asset } = await loadConsoleContext();
  const params = await searchParams;
  const rawStatus = firstParam(params.status);
  const statusFilter = isInvoiceStatus(rawStatus) ? rawStatus : 'all';
  const query = (firstParam(params.q) ?? '').trim().slice(0, 100);

  let invoices;
  let customers;
  try {
    [invoices, customers] = await Promise.all([api.getInvoices(), api.getCustomers()]);
  } catch (caught) {
    return (
      <>
        <PageHeader title="Invoices" />
        <ErrorPanel message={safePageError(caught)} action={<RefreshButton />} />
      </>
    );
  }

  const customersById = new Map(customers.map((customer) => [customer.id, customer]));
  const sorted = sortByCreatedAtDesc(invoices);
  const counts: Record<InvoiceStatus | 'all', number> = {
    all: sorted.length,
    unpaid: 0,
    partial: 0,
    paid: 0,
    overpaid: 0,
  };
  for (const invoice of sorted) {
    counts[invoice.status] += 1;
  }

  const normalizedQuery = query.toLowerCase();
  const filtered = sorted.filter((invoice) => {
    if (statusFilter !== 'all' && invoice.status !== statusFilter) {
      return false;
    }
    if (normalizedQuery.length === 0) {
      return true;
    }
    const customerName = customersById.get(invoice.customerId)?.name ?? '';
    return (
      invoice.reference.toLowerCase().includes(normalizedQuery) ||
      customerName.toLowerCase().includes(normalizedQuery)
    );
  });

  const totalExpected = sumDecimalStrings(filtered.map((invoice) => invoice.amountMinor));
  const totalReceived = sumDecimalStrings(filtered.map((invoice) => invoice.paidAmountMinor));
  const totalOutstanding = sumDecimalStrings(
    filtered.map((invoice) => invoice.outstandingAmountMinor),
  );
  const hasFilters = statusFilter !== 'all' || query.length > 0;

  return (
    <>
      <PageHeader
        title="Invoices"
        description="Exact expected amounts and derived reconciliation status from verified payments. Status is never stored or estimated."
        actions={
          <>
            <RefreshButton />
            <Link href="/invoices/new" className={`${ui.btn} ${ui.btnPrimary ?? ''}`}>
              <PlusIcon size={16} />
              New invoice
            </Link>
          </>
        }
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
                  q: query.length > 0 ? query : undefined,
                })}`}
                className={`${styles.tab ?? ''} ${active ? (styles.tabActive ?? '') : ''}`}
                aria-current={active ? 'page' : undefined}
              >
                {tab.label}
                <span className={styles.tabCount}>{counts[tab.value]}</span>
              </Link>
            );
          })}
        </nav>

        <form method="get" action="/invoices" className={styles.searchForm} role="search">
          {statusFilter !== 'all' ? (
            <input type="hidden" name="status" value={statusFilter} />
          ) : null}
          <div className={styles.searchWrap}>
            <SearchIcon size={16} className={styles.searchIcon} />
            <input
              type="search"
              name="q"
              defaultValue={query}
              className={styles.searchInput}
              placeholder="Search reference or customer"
              aria-label="Search invoices"
              maxLength={100}
            />
          </div>
          <button
            type="submit"
            className={`${ui.btn} ${ui.btnSecondary ?? ''} ${ui.btnSmall ?? ''}`}
          >
            Search
          </button>
          {hasFilters ? (
            <Link
              href="/invoices"
              className={`${ui.btn} ${ui.btnGhost ?? ''} ${ui.btnSmall ?? ''}`}
            >
              Clear
            </Link>
          ) : null}
        </form>
      </div>

      {filtered.length > 0 ? (
        <div className={styles.summaryBar}>
          <span>
            Showing {filtered.length} of {pluralize(invoices.length, 'invoice')}
          </span>
          <span>
            Expected <strong>{formatAmount(totalExpected, asset)}</strong>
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
          {sorted.length === 0 ? (
            <EmptyState
              title="No invoices yet"
              description="Create an invoice with an exact expected amount, then issue a CAP-84 destination so payers can settle it."
              action={
                <Link href="/invoices/new" className={`${ui.btn} ${ui.btnPrimary ?? ''}`}>
                  <PlusIcon size={16} />
                  New invoice
                </Link>
              }
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              title="No invoices match these filters"
              description="Try a different status, or clear the search to see every invoice."
              action={
                <Link href="/invoices" className={`${ui.btn} ${ui.btnSecondary ?? ''}`}>
                  Clear filters
                </Link>
              }
            />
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
                  <th>Progress</th>
                  <th>
                    <span className="srOnly">Open invoice</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((invoice) => {
                  const customer = customersById.get(invoice.customerId);
                  const percent = paymentProgressPercent(
                    invoice.paidAmountMinor,
                    invoice.amountMinor,
                  );
                  const fillClass =
                    invoice.status === 'partial'
                      ? styles.miniFillPartial
                      : invoice.status === 'overpaid'
                        ? styles.miniFillOverpaid
                        : '';
                  return (
                    <tr key={invoice.id}>
                      <td className={ui.cellMain} data-label="Invoice">
                        <Link href={`/invoices/${invoice.id}`} className={ui.rowLink}>
                          {invoice.reference}
                        </Link>
                        <span className={ui.cellSub}>{formatDate(invoice.createdAt)}</span>
                      </td>
                      <td data-label="Customer">
                        {customer ? (
                          <Link href={`/customers/${customer.id}`} className={ui.rowLink}>
                            {customer.name}
                          </Link>
                        ) : (
                          <span className={ui.mutedText}>Unknown customer</span>
                        )}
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
                      <td data-label="Progress">
                        <div className={styles.progressCell}>
                          <div className={styles.miniTrack}>
                            <div
                              className={`${styles.miniFill ?? ''} ${fillClass ?? ''}`}
                              style={{ width: `${percent}%` }}
                            />
                          </div>
                          <span className={styles.progressLabel}>{percent}%</span>
                        </div>
                      </td>
                      <td className={ui.cellActions} data-label="">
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
    </>
  );
}
