import { Link } from '../../../components/app-link';
import { BooksBars, BooksVerdict } from '../../../components/books-bars';
import { CopyButton } from '../../../components/copy-button';
import { ExplorerIconLink } from '../../../components/explorer-link';
import { RetryWebhookButton } from '../../../components/forms/retry-webhook-button';
import { LoadError } from '../../../components/load-error';
import { RefreshButton } from '../../../components/refresh-button';
import { SettleButton } from '../../../components/settle-button';
import {
  EmptyState,
  PageHeader,
  Panel,
  PanelBody,
  PanelHeader,
  TextLink,
} from '../../../components/ui';
import ui from '../../../components/ui.module.css';
import {
  formatAmount,
  formatDateTime,
  formatRelativeTime,
  groupDecimalString,
  truncateMiddle,
} from '../../../lib/amount';
import type { Books, BooksMovement, WebhookDeliveries } from '../../../lib/api-client';
import {
  buildQueryString,
  firstParam,
  pluralize,
  stellarExpertAddressUrl,
  stellarExpertTxUrl,
  type SearchParams,
} from '../../../lib/console';
import type { AssetDisplayConfig } from '../../../config/env';
import { loadConsoleContext } from '../../../lib/server/console';
import styles from '../pages.module.css';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Books' };

const EXPLANATIONS: Readonly<Record<Books['status'], string>> = {
  balanced:
    'Every payment recorded here, less everything that left the contract, equals the balance the chain reports for it.',
  catching_up:
    'The balance changed in a ledger that has not been read yet. After a payment this clears in a few seconds, and after a break once the worker has caught up.',
  mismatch:
    'The chain reports a different balance than the recorded transfers add up to. Check that ingestion started at or before the ledger the contract was deployed in.',
  unchecked: 'The worker has not reported a balance yet. Check that it is running.',
};

const MOVEMENT_LABELS: Readonly<Record<BooksMovement['kind'], string>> = {
  settlement: 'Settled',
  refund: 'Refunded',
  untagged_deposit: 'Deposit with no invoice address',
  clawback: 'Clawed back by the issuer',
};

const EVENT_LABELS: Readonly<Record<string, string>> = {
  'payment.received': 'Payment received',
  'invoice.paid': 'Invoice paid',
  'payment.refunded': 'Payment refunded',
  'treasury.changed': 'Treasury settings changed',
};

const DELIVERY_LABELS = {
  pending: 'Waiting to send',
  delivered: 'Delivered',
  failed: 'Gave up',
} as const;

export default async function BooksPage({ searchParams }: { readonly searchParams: SearchParams }) {
  const { api, assets, readOnly } = await loadConsoleContext();
  const params = await searchParams;
  const onlyFailed = firstParam(params.webhooks) === 'failed';
  const listed = assets.more.find(({ code }) => code === firstParam(params.asset));
  const asset = listed ?? assets.main;

  let books: Books;
  let webhooks: WebhookDeliveries;
  try {
    [books, webhooks] = await Promise.all([
      api.getBooks(listed?.contractId),
      api.getWebhookDeliveries(onlyFailed ? { status: 'failed', limit: 100 } : {}),
    ]);
  } catch (caught) {
    return <LoadError title="Books" error={caught} />;
  }
  const nowMs = Date.now();
  const hiddenFailures =
    webhooks.counts.failed > webhooks.items.filter(({ status }) => status === 'failed').length;

  return (
    <>
      <PageHeader
        title="Books"
        description="What MuxLedger recorded, against what the chain says the contract holds."
        actions={<RefreshButton />}
      />

      {assets.more.length === 0 ? null : (
        <div className={styles.toolbar}>
          <nav className={styles.tabs} aria-label="Books by asset">
            {[undefined, ...assets.more].map((tab) => (
              <Link
                key={tab?.code ?? ''}
                href={`/books${buildQueryString({ asset: tab?.code })}`}
                className={`${styles.tab} ${tab === listed ? styles.tabActive : ''}`}
                aria-current={tab === listed ? 'page' : undefined}
              >
                {(tab ?? assets.main)?.code}
              </Link>
            ))}
          </nav>
        </div>
      )}

      <div className={styles.detailGrid}>
        <div className={styles.detailStack}>
          <Panel className={styles.booksPanel}>
            <BooksVerdict books={books} />
            <BooksBars books={books} asset={asset} />
            <p className={styles.booksNote}>{EXPLANATIONS[books.status]}</p>
          </Panel>

          <Panel>
            <PanelHeader title="Money that was not an invoice payment" />
            {books.movements.length === 0 ? (
              <PanelBody>
                <EmptyState
                  title={`No ${asset?.code ?? 'money'} has left the contract yet`}
                  description="Settlements, refunds and stray deposits are listed here."
                />
              </PanelBody>
            ) : (
              <div className={ui.tableWrap}>
                <table className={ui.table}>
                  <thead>
                    <tr>
                      <th>What</th>
                      <th>To or from</th>
                      <th>Ledger</th>
                      <th className={ui.num}>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {books.movements.map((movement) => (
                      <tr key={movement.eventId}>
                        <td className={ui.cellMain} data-label="What">
                          <a
                            href={stellarExpertTxUrl(movement.txHash)}
                            target="_blank"
                            rel="noreferrer noopener"
                            className={ui.rowLink}
                          >
                            {MOVEMENT_LABELS[movement.kind]}
                            <span className="srOnly"> (transaction, opens in a new tab)</span>
                          </a>
                          <span className={ui.cellSub}>
                            {formatDateTime(movement.eventLedgerClosedAt)}
                          </span>
                        </td>
                        <td data-label="To or from">
                          <span className={ui.cellMono} title={movement.counterparty}>
                            {truncateMiddle(movement.counterparty, 6, 6)}
                          </span>
                        </td>
                        <td data-label="Ledger" className="tnum">
                          {groupDecimalString(String(movement.ledger))}
                        </td>
                        <td data-label="Amount" className={`${ui.num} ${ui.cellStrong}`}>
                          {movement.kind === 'untagged_deposit' ? '' : '−'}
                          {formatAmount(movement.amountMinor, asset)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>

        <div className={styles.detailStack}>
          <Panel>
            <PanelHeader title="Settle" />
            <PanelBody>
              <p className={styles.panelCopy}>
                Sends what the contract holds, less what it keeps back, to the payout address stored
                inside it. Anyone can press this, including you: the button signs with a free test
                account that has no rights over the money.
              </p>
              {books.treasury ? <TreasuryTerms treasury={books.treasury} asset={asset} /> : null}
              <SettleButton
                key={books.assetContractId}
                nothingToSettle={books.treasury?.availableToSettleMinor === '0'}
                treasuryId={books.contractId}
                assetContractId={books.assetContractId}
                recordedTxHashes={books.movements.map((movement) => movement.txHash)}
              />
            </PanelBody>
          </Panel>

          <Panel>
            <PanelHeader title="Webhooks" />
            <PanelBody>
              {!webhooks.enabled ? (
                <p className={styles.panelCopy}>
                  Set <code className="mono">WEBHOOK_URL</code> and{' '}
                  <code className="mono">WEBHOOK_SECRET</code> on the API to have payments and
                  refunds sent to your own system.
                </p>
              ) : webhooks.items.length === 0 ? (
                <p className={styles.panelCopy}>
                  {onlyFailed ? 'No delivery has given up.' : 'Nothing has been sent yet.'}
                </p>
              ) : (
                <ul className={styles.deliveries}>
                  {webhooks.items.map((delivery) => (
                    <li key={delivery.id}>
                      <span>
                        <strong>{EVENT_LABELS[delivery.eventType] ?? delivery.eventType}</strong>
                        <span className={ui.cellSub}>
                          {formatRelativeTime(delivery.createdAt, nowMs)}
                        </span>
                      </span>
                      <span className={styles.deliveryState}>
                        <span className={delivery.status === 'failed' ? styles.deliveryFailed : ''}>
                          {DELIVERY_LABELS[delivery.status]}
                        </span>
                        <span className={ui.cellSub}>
                          {delivery.lastResponse === null
                            ? null
                            : delivery.attempts === 0
                              ? `Last answer ${delivery.lastResponse}`
                              : `${delivery.lastResponse}, ${pluralize(delivery.attempts, 'attempt')}`}
                        </span>
                        {delivery.status === 'failed' && !readOnly ? (
                          <span className={styles.deliveryRetry}>
                            <RetryWebhookButton deliveryId={delivery.id} />
                          </span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {onlyFailed ? (
                <TextLink href={`/books${buildQueryString({ asset: listed?.code })}`}>
                  Show the latest deliveries
                </TextLink>
              ) : hiddenFailures ? (
                <TextLink
                  href={`/books${buildQueryString({ asset: listed?.code, webhooks: 'failed' })}`}
                >
                  {`Show ${pluralize(webhooks.counts.failed, 'delivery', 'deliveries')} that gave up`}
                </TextLink>
              ) : null}
            </PanelBody>
          </Panel>
        </div>
      </div>
    </>
  );
}

/** Read from the contract itself, so this is where the money would really go. */
function TreasuryTerms({
  treasury,
  asset,
}: {
  readonly treasury: NonNullable<Books['treasury']>;
  readonly asset: AssetDisplayConfig | null;
}) {
  const accounts = [
    { label: 'Pays out to', address: treasury.settlementAddress, copy: 'Copy payout address' },
    { label: 'Controlled by', address: treasury.admin, copy: 'Copy admin address' },
  ];
  return (
    <dl className={`${ui.kvList} ${styles.treasuryTerms}`}>
      {treasury.availableToSettleMinor === null ? null : (
        <div className={ui.kvRow}>
          <dt>Can be settled now</dt>
          <dd className="tnum">{formatAmount(treasury.availableToSettleMinor, asset)}</dd>
        </div>
      )}
      <div className={ui.kvRow}>
        <dt>Kept back for refunds</dt>
        <dd className="tnum">{formatAmount(treasury.reserveMinor, asset)}</dd>
      </div>
      {accounts.map(({ label, address, copy }) => (
        <div key={label} className={ui.kvRow}>
          <dt>{label}</dt>
          <dd className={styles.kvStack}>
            <span className={`${styles.kvMono} mono`} title={address}>
              {truncateMiddle(address, 6, 6)}
            </span>
            <span className={styles.kvActions}>
              <CopyButton value={address} compact label={copy} />
              <ExplorerIconLink
                href={stellarExpertAddressUrl(address)}
                label={`${label}: view on Stellar Expert`}
              />
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
