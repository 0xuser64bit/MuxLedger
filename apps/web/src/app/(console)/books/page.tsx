import { BooksBars, BooksVerdict } from '../../../components/books-bars';
import { RefreshButton } from '../../../components/refresh-button';
import { SettleButton } from '../../../components/settle-button';
import {
  EmptyState,
  ErrorPanel,
  PageHeader,
  Panel,
  PanelBody,
  PanelHeader,
  ui,
} from '../../../components/ui';
import {
  formatAmount,
  formatDateTime,
  formatRelativeTime,
  groupDecimalString,
  truncateMiddle,
} from '../../../lib/amount';
import type { Books, BooksMovement, WebhookDeliveries } from '../../../lib/api-client';
import { pluralize, stellarExpertTxUrl } from '../../../lib/console';
import { loadConsoleContext, safePageError } from '../../../lib/server/console';
import styles from '../pages.module.css';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Books' };

const EXPLANATIONS: Readonly<Record<Books['status'], string>> = {
  balanced:
    'Every payment recorded here, less what was settled and refunded, equals the balance the chain reports for the contract.',
  catching_up:
    'The balance changed in a ledger that has not been read yet. This usually clears in a few seconds.',
  mismatch:
    'The chain reports a different balance than the recorded transfers add up to. Check that ingestion started at or before the ledger the contract was deployed in.',
  unchecked: 'The worker has not reported a balance yet. Check that it is running.',
};

const MOVEMENT_LABELS: Readonly<Record<BooksMovement['kind'], string>> = {
  settlement: 'Settled',
  refund: 'Refunded',
  untagged_deposit: 'Deposit with no invoice address',
};

const EVENT_LABELS: Readonly<Record<string, string>> = {
  'payment.received': 'Payment received',
  'invoice.paid': 'Invoice paid',
  'payment.refunded': 'Payment refunded',
};

const DELIVERY_LABELS = {
  pending: 'Waiting to send',
  delivered: 'Delivered',
  failed: 'Gave up',
} as const;

export default async function BooksPage() {
  const { api, asset } = await loadConsoleContext();

  let books: Books;
  let webhooks: WebhookDeliveries;
  try {
    [books, webhooks] = await Promise.all([api.getBooks(), api.getWebhookDeliveries()]);
  } catch (caught) {
    return (
      <>
        <PageHeader title="Books" />
        <ErrorPanel message={safePageError(caught)} action={<RefreshButton />} />
      </>
    );
  }
  const nowMs = Date.now();

  return (
    <>
      <PageHeader
        title="Books"
        description="What MuxLedger recorded, against what the chain says the contract holds."
        actions={<RefreshButton />}
      />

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
                  title="Nothing has left the contract yet"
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
                Sends the contract&apos;s balance to the payout address stored inside it. Anyone can
                press this, including you: the button signs with a free test account that has no
                rights over the money.
              </p>
              <SettleButton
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
                <p className={styles.panelCopy}>Nothing has been sent yet.</p>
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
                            : `${delivery.lastResponse}, ${pluralize(delivery.attempts, 'attempt')}`}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </PanelBody>
          </Panel>
        </div>
      </div>
    </>
  );
}
