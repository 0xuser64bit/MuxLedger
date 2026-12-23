import { redirect } from 'next/navigation';

import { Link } from '../../../components/app-link';
import { MuxedAddress } from '../../../components/address';
import { CopyButton } from '../../../components/copy-button';
import { ChevronRightIcon, PlusIcon, SearchIcon } from '../../../components/icons';
import { Pagination } from '../../../components/pagination';
import { RefreshButton } from '../../../components/refresh-button';
import { EmptyState, ErrorPanel, PageHeader, Panel, ui } from '../../../components/ui';
import { formatDate } from '../../../lib/amount';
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

export const metadata = { title: 'Addresses' };

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function DestinationsPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { api, readOnly } = await loadConsoleContext();
  const params = await searchParams;
  const query = (firstParam(params.q) ?? '').trim().slice(0, 100);
  const requestedPage = parsePageParam(firstParam(params.page));
  const offset = (requestedPage - 1) * CONSOLE_PAGE_SIZE;

  let data;
  try {
    data = await api.getDestinationsPage({
      ...(query.length > 0 ? { q: query } : {}),
      limit: CONSOLE_PAGE_SIZE,
      offset,
    });
  } catch (caught) {
    return (
      <>
        <PageHeader title="Addresses" />
        <ErrorPanel message={safePageError(caught)} action={<RefreshButton />} />
      </>
    );
  }

  const totalPages = totalPagesFor(data.total);
  const queryParams = { q: query.length > 0 ? query : undefined };
  if (requestedPage > totalPages) {
    redirect(buildPageHref('/destinations', queryParams, totalPages));
  }

  return (
    <>
      <PageHeader
        title="Addresses"
        description="Every address pays into the same contract. The bold end says whose it is."
        actions={
          <>
            <RefreshButton />
            {readOnly ? null : (
              <Link href="/destinations/new" className={`${ui.btn} ${ui.btnPrimary ?? ''}`}>
                <PlusIcon size={16} />
                Issue address
              </Link>
            )}
          </>
        }
      />

      <div className={styles.toolbar}>
        <form method="get" action="/destinations" className={styles.searchForm} role="search">
          <div className={styles.searchWrap}>
            <SearchIcon size={16} className={styles.searchIcon} />
            <input
              key={query}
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
              href="/destinations"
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
            {pluralize(data.total, 'address', 'addresses')}
          </span>
          <span>
            For invoices <strong>{data.counts.invoiceLinked}</strong>
          </span>
          <span>
            For customers <strong>{data.counts.customerOnly}</strong>
          </span>
        </div>
      ) : null}

      <Panel>
        {data.items.length === 0 ? (
          query.length > 0 ? (
            <EmptyState
              title="No addresses match this search"
              description="Try part of a W… address, a muxed ID, a customer name, or an invoice reference."
              action={
                <Link href="/destinations" className={`${ui.btn} ${ui.btnSecondary ?? ''}`}>
                  Clear search
                </Link>
              }
            />
          ) : (
            <EmptyState
              title="No addresses yet"
              description={
                readOnly
                  ? 'No destinations are present in the demo workspace.'
                  : 'Issue a W… address for an invoice or customer account. Payers send the asset to it; MuxLedger verifies and attributes the payment.'
              }
              action={
                readOnly ? undefined : (
                  <Link href="/destinations/new" className={`${ui.btn} ${ui.btnPrimary ?? ''}`}>
                    <PlusIcon size={16} />
                    Issue address
                  </Link>
                )
              }
            />
          )
        ) : (
          <div className={styles.destinationRows}>
            {data.items.map((destination) => {
              const hasInvoice = destination.invoiceId !== null;
              return (
                <article key={destination.id} className={styles.destinationRow}>
                  <div className={styles.destinationRowMain}>
                    <div className={styles.destinationRowAddress}>
                      <Link href={`/destinations/${destination.id}`} className={styles.addressLink}>
                        <MuxedAddress value={destination.address} />
                      </Link>
                      <CopyButton
                        value={destination.address}
                        compact
                        label="Copy destination address"
                      />
                    </div>
                    <div className={styles.destinationRowMeta}>
                      <Link href={`/customers/${destination.customerId}`} className={ui.rowLink}>
                        {destination.customerName}
                      </Link>
                      <span aria-hidden="true">·</span>
                      {hasInvoice ? (
                        <Link
                          href={`/invoices/${destination.invoiceId ?? ''}`}
                          className={ui.rowLink}
                        >
                          {destination.invoiceReference ?? 'Invoice'}
                        </Link>
                      ) : (
                        <span>Customer account</span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="mono">number {destination.muxedId}</span>
                    </div>
                  </div>
                  <div className={styles.destinationRowSide}>
                    <span
                      className={`${ui.badge} ${
                        hasInvoice ? (ui.attributionInvoice ?? '') : (ui.attributionCustomer ?? '')
                      }`}
                    >
                      {hasInvoice ? 'Invoice' : 'Customer account'}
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

      <Pagination
        page={requestedPage}
        total={data.total}
        limit={CONSOLE_PAGE_SIZE}
        basePath="/destinations"
        query={queryParams}
      />
    </>
  );
}
