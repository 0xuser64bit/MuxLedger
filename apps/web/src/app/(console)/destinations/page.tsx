import Link from 'next/link';

import { CopyButton } from '../../../components/copy-button';
import { ChevronRightIcon, PlusIcon, SearchIcon } from '../../../components/icons';
import { RefreshButton } from '../../../components/refresh-button';
import { EmptyState, ErrorPanel, PageHeader, Panel, ui } from '../../../components/ui';
import { formatDate } from '../../../lib/amount';
import { buildQueryString, pluralize, sortByCreatedAtDesc } from '../../../lib/console';
import { loadConsoleContext, safePageError } from '../../../lib/server/console';
import styles from '../pages.module.css';

export const dynamic = 'force-dynamic';

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function DestinationsPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { api } = await loadConsoleContext();
  const params = await searchParams;
  const query = (firstParam(params.q) ?? '').trim().slice(0, 100);

  let destinations;
  let invoices;
  let customers;
  try {
    [destinations, invoices, customers] = await Promise.all([
      api.getDestinations(),
      api.getInvoices(),
      api.getCustomers(),
    ]);
  } catch (caught) {
    return (
      <>
        <PageHeader title="Destinations" />
        <ErrorPanel message={safePageError(caught)} action={<RefreshButton />} />
      </>
    );
  }

  const invoicesById = new Map(invoices.map((invoice) => [invoice.id, invoice]));
  const customersById = new Map(customers.map((customer) => [customer.id, customer]));
  const sorted = sortByCreatedAtDesc(destinations);

  const normalizedQuery = query.toLowerCase();
  const filtered = sorted.filter((destination) => {
    if (normalizedQuery.length === 0) {
      return true;
    }
    const customer = customersById.get(destination.customerId);
    const invoice =
      destination.invoiceId !== null ? invoicesById.get(destination.invoiceId) : undefined;
    return (
      destination.address.toLowerCase().includes(normalizedQuery) ||
      destination.muxedId.includes(normalizedQuery) ||
      (customer?.name.toLowerCase().includes(normalizedQuery) ?? false) ||
      (invoice?.reference.toLowerCase().includes(normalizedQuery) ?? false)
    );
  });

  return (
    <>
      <PageHeader
        title="Destinations"
        description="Immutable CAP-84 virtual addresses. Each W… address resolves to the pooled contract and carries a unique uint64 muxed ID."
        actions={
          <>
            <RefreshButton />
            <Link href="/destinations/new" className={`${ui.btn} ${ui.btnPrimary ?? ''}`}>
              <PlusIcon size={16} />
              Issue destination
            </Link>
          </>
        }
      />

      <div className={styles.toolbar}>
        <form method="get" action="/destinations" className={styles.searchForm} role="search">
          <div className={styles.searchWrap}>
            <SearchIcon size={16} className={styles.searchIcon} />
            <input
              type="search"
              name="q"
              defaultValue={query}
              className={styles.searchInput}
              placeholder="Search address, owner, or invoice"
              aria-label="Search destinations"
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
              href={`/destinations${buildQueryString({})}`}
              className={`${ui.btn} ${ui.btnGhost ?? ''} ${ui.btnSmall ?? ''}`}
            >
              Clear
            </Link>
          ) : null}
        </form>
      </div>

      {destinations.length > 0 ? (
        <div className={styles.summaryBar}>
          <span>
            Showing {filtered.length} of {pluralize(destinations.length, 'destination')}
          </span>
          <span>
            Invoice-linked{' '}
            <strong>
              {destinations.filter((destination) => destination.invoiceId !== null).length}
            </strong>
          </span>
          <span>
            Customer-only{' '}
            <strong>
              {destinations.filter((destination) => destination.invoiceId === null).length}
            </strong>
          </span>
        </div>
      ) : null}

      <Panel>
        {destinations.length === 0 ? (
          <EmptyState
            title="No destinations issued yet"
            description="Issue a W… address for an invoice or customer account. Payers send the asset to it; MuxLedger verifies and attributes the payment."
            action={
              <Link href="/destinations/new" className={`${ui.btn} ${ui.btnPrimary ?? ''}`}>
                <PlusIcon size={16} />
                Issue destination
              </Link>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No destinations match this search"
            description="Try part of a W… address, a muxed ID, a customer name, or an invoice reference."
            action={
              <Link href="/destinations" className={`${ui.btn} ${ui.btnSecondary ?? ''}`}>
                Clear search
              </Link>
            }
          />
        ) : (
          <div className={styles.destinationRows}>
            {filtered.map((destination) => {
              const customer = customersById.get(destination.customerId);
              const invoice =
                destination.invoiceId !== null
                  ? invoicesById.get(destination.invoiceId)
                  : undefined;
              return (
                <article key={destination.id} className={styles.destinationRow}>
                  <div className={styles.destinationRowMain}>
                    <div className={styles.destinationRowAddress}>
                      <Link href={`/destinations/${destination.id}`} className={styles.addressLink}>
                        {destination.address}
                      </Link>
                      <CopyButton
                        value={destination.address}
                        compact
                        label="Copy destination address"
                      />
                    </div>
                    <div className={styles.destinationRowMeta}>
                      <span>{customer?.name ?? 'Unknown customer'}</span>
                      <span aria-hidden="true">·</span>
                      {invoice ? (
                        <Link href={`/invoices/${invoice.id}`} className={ui.rowLink}>
                          {invoice.reference}
                        </Link>
                      ) : (
                        <span>Customer account</span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="mono">muxed ID {destination.muxedId}</span>
                    </div>
                  </div>
                  <div className={styles.destinationRowSide}>
                    <span
                      className={`${ui.badge} ${
                        invoice ? (ui.attributionInvoice ?? '') : (ui.attributionCustomer ?? '')
                      }`}
                    >
                      {invoice ? 'Invoice' : 'Customer account'}
                    </span>
                    <span className={styles.destinationRowDate}>
                      Issued {formatDate(destination.createdAt)}
                    </span>
                    <Link
                      href={`/destinations/${destination.id}`}
                      className={styles.destinationRowLink}
                    >
                      Details
                      <ChevronRightIcon size={13} />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </Panel>
    </>
  );
}
