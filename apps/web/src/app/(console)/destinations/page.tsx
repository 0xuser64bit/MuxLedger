import { redirect } from 'next/navigation';

import { MuxedAddress } from '../../../components/address';
import { Link } from '../../../components/app-link';
import { CopyButton } from '../../../components/copy-button';
import { CustomerFilter } from '../../../components/customer-filter';
import { ChevronRightIcon, PlusIcon } from '../../../components/icons';
import { LoadError } from '../../../components/load-error';
import { Pagination } from '../../../components/pagination';
import { RefreshButton } from '../../../components/refresh-button';
import { SearchForm } from '../../../components/search-form';
import { EmptyState, PageHeader, Panel } from '../../../components/ui';
import ui from '../../../components/ui.module.css';
import { formatDate } from '../../../lib/amount';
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
import { uuidParam } from '../../../lib/ids';
import { loadConsoleContext } from '../../../lib/server/console';
import styles from '../pages.module.css';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Addresses' };

export default async function DestinationsPage({
  searchParams,
}: {
  readonly searchParams: SearchParams;
}) {
  const { api, readOnly } = await loadConsoleContext();
  const params = await searchParams;
  const query = (firstParam(params.q) ?? '').trim().slice(0, 100);
  const customerId = uuidParam(params.customerId);
  const requestedPage = parsePageParam(firstParam(params.page));
  const offset = (requestedPage - 1) * CONSOLE_PAGE_SIZE;

  let data;
  let customer;
  try {
    [data, customer] = await Promise.all([
      api.getDestinationsPage({
        customerId,
        ...(query.length > 0 ? { q: query } : {}),
        limit: CONSOLE_PAGE_SIZE,
        offset,
      }),
      customerId === undefined ? null : api.getCustomer(customerId),
    ]);
  } catch (caught) {
    return <LoadError title="Addresses" error={caught} />;
  }

  const totalPages = totalPagesFor(data.total);
  const queryParams = { customerId, q: query.length > 0 ? query : undefined };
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
              <Link href="/destinations/new" className={`${ui.btn} ${ui.btnPrimary}`}>
                <PlusIcon size={16} />
                Issue address
              </Link>
            )}
          </>
        }
      />

      <CustomerFilter
        customer={customer}
        allHref={buildPageHref('/destinations', { ...queryParams, customerId: undefined }, 1)}
      />

      <div className={styles.toolbar}>
        <SearchForm
          action="/destinations"
          label="Search addresses"
          placeholder="Search address, owner or invoice"
          query={query}
          filters={{ customerId }}
        />
      </div>

      {data.total > 0 ? (
        <div className={styles.summaryBar}>
          <span>
            Showing {pageRangeLabel(data.total, data.offset, data.items.length)} of{' '}
            {pluralize(data.total, 'address', 'addresses')}
          </span>
          <span>
            For invoices <strong>{formatCount(data.counts.invoiceLinked)}</strong>
          </span>
          <span>
            For customers <strong>{formatCount(data.counts.customerOnly)}</strong>
          </span>
        </div>
      ) : null}

      <Panel>
        {data.items.length === 0 ? (
          query.length > 0 || customerId !== undefined ? (
            <EmptyState
              title="No addresses match this search"
              description="Try part of a W… address, a muxed ID, a customer name, or an invoice reference."
              action={
                <Link href="/destinations" className={`${ui.btn} ${ui.btnSecondary}`}>
                  Clear search
                </Link>
              }
            />
          ) : (
            <EmptyState
              title="No addresses yet"
              description={
                readOnly
                  ? 'There are no addresses in the demo workspace.'
                  : 'Issue one for an invoice or a customer. Whatever is paid to it is matched to them.'
              }
              action={
                readOnly ? undefined : (
                  <Link href="/destinations/new" className={`${ui.btn} ${ui.btnPrimary}`}>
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
                      <CopyButton value={destination.address} compact label="Copy address" />
                    </div>
                    <div className={styles.destinationRowMeta}>
                      <Link href={`/customers/${destination.customerId}`} className={ui.rowLink}>
                        {destination.customerName}
                      </Link>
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
                      <span>Muxed ID {destination.muxedId}</span>
                    </div>
                  </div>
                  <div className={styles.destinationRowSide}>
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
