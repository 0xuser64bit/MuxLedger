import { redirect } from 'next/navigation';

import { Link } from '../../../components/app-link';
import { CopyButton } from '../../../components/copy-button';
import { ExternalLinkIcon, SearchIcon, ShieldIcon } from '../../../components/icons';
import { Pagination } from '../../../components/pagination';
import { RefreshButton } from '../../../components/refresh-button';
import {
  AttributionBadge,
  EmptyState,
  ErrorPanel,
  PageHeader,
  Panel,
  ui,
} from '../../../components/ui';
import {
  formatAmount,
  formatDateTime,
  groupDecimalString,
  truncateMiddle,
} from '../../../lib/amount';
import {
  CONSOLE_PAGE_SIZE,
  buildPageHref,
  buildQueryString,
  pageRangeLabel,
  parsePageParam,
  paymentAttribution,
  pluralize,
  stellarExpertTxUrl,
  totalPagesFor,
  type AttributionKind,
} from '../../../lib/console';
import { loadConsoleContext, safePageError } from '../../../lib/server/console';
import styles from '../pages.module.css';

export const dynamic = 'force-dynamic';

type AttributionFilter = 'all' | AttributionKind;

const TABS: readonly { readonly value: AttributionFilter; readonly label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'invoice', label: 'Invoices' },
  { value: 'customer', label: 'Customer accounts' },
  { value: 'unmatched', label: 'Unmatched' },
];

function isAttributionFilter(value: string | undefined): value is AttributionKind {
  return value === 'invoice' || value === 'customer' || value === 'unmatched';
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function PaymentsPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { api, asset } = await loadConsoleContext();
  const params = await searchParams;
  const rawFilter = firstParam(params.attribution);
  const filter: AttributionFilter = isAttributionFilter(rawFilter) ? rawFilter : 'all';
  const query = (firstParam(params.q) ?? '').trim().slice(0, 100);
  const requestedPage = parsePageParam(firstParam(params.page));
  const offset = (requestedPage - 1) * CONSOLE_PAGE_SIZE;

  let data;
  try {
    data = await api.getPaymentsPage({
      ...(filter !== 'all' ? { attribution: filter } : {}),
      ...(query.length > 0 ? { q: query } : {}),
      limit: CONSOLE_PAGE_SIZE,
      offset,
    });
  } catch (caught) {
    return (
      <>
        <PageHeader title="Payments" />
        <ErrorPanel message={safePageError(caught)} action={<RefreshButton />} />
      </>
    );
  }

  const totalPages = totalPagesFor(data.total);
  const queryParams = {
    attribution: filter !== 'all' ? filter : undefined,
    q: query.length > 0 ? query : undefined,
  };
  if (requestedPage > totalPages) {
    redirect(buildPageHref('/payments', queryParams, totalPages));
  }

  const counts = data.counts;
  const filtered = data.items;
  const hasFilters = filter !== 'all' || query.length > 0;
  const noPaymentsYet = query.length === 0 && counts.all === 0;

  return (
    <>
      <PageHeader
        title="Payments"
        description="Verified SAC transfers ingested from Stellar testnet RPC. Every row is backed by a successful transaction, matching ledger, and unique event ID."
        actions={<RefreshButton />}
      />

      <div className={styles.toolbar}>
        <nav className={styles.tabs} aria-label="Filter payments by attribution">
          {TABS.map((tab) => {
            const active = filter === tab.value;
            return (
              <Link
                key={tab.value}
                href={`/payments${buildQueryString({
                  attribution: tab.value === 'all' ? undefined : tab.value,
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

        <form method="get" action="/payments" className={styles.searchForm} role="search">
          {filter !== 'all' ? <input type="hidden" name="attribution" value={filter} /> : null}
          <div className={styles.searchWrap}>
            <SearchIcon size={16} className={styles.searchIcon} />
            <input
              key={query}
              type="search"
              name="q"
              defaultValue={query}
              className={styles.searchInput}
              placeholder="Search tx, address, invoice, or customer"
              aria-label="Search payments"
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
              href="/payments"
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
            Showing {pageRangeLabel(data.total, data.offset, filtered.length)} of{' '}
            {pluralize(data.total, 'verified payment')}
          </span>
          <span>
            Matching total <strong>{formatAmount(data.filteredAmountMinor, asset)}</strong>
          </span>
        </div>
      ) : null}

      <Panel>
        <div className={ui.tableWrap}>
          {filtered.length === 0 ? (
            noPaymentsYet ? (
              <EmptyState
                title="No verified payments yet"
                description="The worker records payments here after confirming SAC transfer events from Stellar RPC. Unmatched transfers to the pooled contract are kept visible too."
              />
            ) : (
              <EmptyState
                title="No payments match these filters"
                description="Try a different attribution filter, or clear the search to see every verified payment."
                action={
                  <Link href="/payments" className={`${ui.btn} ${ui.btnSecondary ?? ''}`}>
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
                  <th>Attribution</th>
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
                        <div className={`${ui.cellStack} ${styles.cellRight ?? ''}`}>
                          {formatAmount(payment.amountMinor, asset)}
                          <span className={ui.cellSub}>muxed ID {payment.muxedId}</span>
                        </div>
                      </td>
                      <td data-label="Attribution">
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
                            <span className={ui.fieldHint}>
                              No issued destination for muxed ID {payment.muxedId}
                            </span>
                          )}
                        </div>
                      </td>
                      <td data-label="From">
                        <span className={styles.kvActions}>
                          <span className={ui.cellMono} title={payment.fromAddress}>
                            {truncateMiddle(payment.fromAddress, 8, 6)}
                          </span>
                          <CopyButton
                            value={payment.fromAddress}
                            compact
                            label="Copy sender address"
                          />
                        </span>
                      </td>
                      <td data-label="Ledger">
                        <div className={ui.cellStack}>
                          <span className={ui.cellStrong}>
                            #{groupDecimalString(String(payment.ledger))}
                          </span>
                          <span className={ui.cellSub}>
                            {formatDateTime(payment.eventLedgerClosedAt)}
                          </span>
                        </div>
                      </td>
                      <td data-label="Transaction">
                        <div className={ui.cellStack}>
                          <a
                            href={stellarExpertTxUrl(payment.txHash)}
                            target="_blank"
                            rel="noreferrer noopener"
                            className={styles.expertLink}
                          >
                            <span className="mono">
                              {payment.txHash.slice(0, 8)}…{payment.txHash.slice(-6)}
                            </span>
                            <ExternalLinkIcon size={13} />
                            <span className="srOnly"> (opens on Stellar Expert in a new tab)</span>
                          </a>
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

      <div className={styles.infoCard} style={{ marginTop: '1rem' }}>
        <p className={ui.mutedText} style={{ fontSize: '0.82rem', lineHeight: 1.6 }}>
          <ShieldIcon
            size={14}
            style={{ display: 'inline', verticalAlign: '-2px', marginRight: '0.35rem' }}
          />
          Payments are recorded once per RPC event ID, so replays and worker restarts cannot
          double-count. Unmatched payments are verified transfers whose muxed ID has no issued
          destination; they remain visible for auditing but never count toward an invoice.
        </p>
      </div>
    </>
  );
}
