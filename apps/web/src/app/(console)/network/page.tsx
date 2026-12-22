import { CopyButton } from '../../../components/copy-button';
import {
  AlertIcon,
  CheckIcon,
  ClockIcon,
  ExternalLinkIcon,
  LockIcon,
  NetworkIcon,
  ShieldIcon,
} from '../../../components/icons';
import { RefreshButton } from '../../../components/refresh-button';
import { ErrorPanel, PageHeader, Panel, PanelBody, PanelHeader, ui } from '../../../components/ui';
import {
  formatDateTime,
  formatRelativeTime,
  groupDecimalString,
  truncateMiddle,
} from '../../../lib/amount';
import {
  stellarExpertContractUrl,
  summarizeIngestion,
  type IngestionTone,
} from '../../../lib/console';
import { loadConsoleContext, safePageError } from '../../../lib/server/console';
import styles from '../pages.module.css';

export const dynamic = 'force-dynamic';

const TONE_CLASS: Record<IngestionTone, string> = {
  ok: styles.toneOk ?? '',
  warn: styles.toneWarn ?? '',
  danger: styles.toneDanger ?? '',
  neutral: styles.toneNeutral ?? '',
};

const BANNER_CLASS: Record<IngestionTone, string> = {
  ok: styles.bannerOk ?? '',
  warn: styles.bannerWarn ?? '',
  danger: styles.bannerDanger ?? '',
  neutral: styles.bannerNeutral ?? '',
};

const BOUNDARIES = [
  {
    title: 'Off-chain attribution',
    copy: 'Invoice totals are attributed ledger records, not the pooled contract’s on-chain asset balance. Every W… address shares that single contract balance.',
    Icon: ShieldIcon,
  },
  {
    title: 'No custody or signing',
    copy: 'MuxLedger holds no private keys, signs no transactions, sponsors no fees, and submits nothing on-chain. Payers pay from their own wallets.',
    Icon: LockIcon,
  },
  {
    title: 'Verified ingestion',
    copy: 'RPC events are untrusted until contract, event shape, transaction success, ledger, and hash checks pass. Malformed data and retention gaps fail closed.',
    Icon: NetworkIcon,
  },
  {
    title: 'Idempotent ledger',
    copy: 'The unique RPC event ID is the idempotency key. Cursors advance only after a complete verified scan, so replays never double-count.',
    Icon: CheckIcon,
  },
] as const;

export default async function NetworkPage() {
  const { api } = await loadConsoleContext();

  let status;
  try {
    status = await api.getStatus();
  } catch (caught) {
    return (
      <>
        <PageHeader title="Network & ingestion" />
        <ErrorPanel message={safePageError(caught)} action={<RefreshButton />} />
      </>
    );
  }

  const nowMs = Date.now();
  const summary = summarizeIngestion(status, nowMs);
  const { cursor, enabled, pollIntervalMs, confirmationLag, streamKey } = status.ingestion;
  const SummaryIcon =
    summary.tone === 'ok' ? ShieldIcon : summary.tone === 'neutral' ? ClockIcon : AlertIcon;
  const pollIntervalLabel =
    pollIntervalMs % 1000 === 0 ? `${pollIntervalMs / 1000} seconds` : `${pollIntervalMs} ms`;

  return (
    <>
      <PageHeader
        title="Network & ingestion"
        description="Configured Stellar testnet scope and the worker’s last reported ingestion state. Only the worker writes cursor telemetry."
        actions={<RefreshButton />}
      />

      <div className={styles.detailGrid}>
        <div className={styles.detailStack}>
          <Panel>
            <PanelHeader
              title="Worker ingestion"
              subtitle="Status from the latest poll recorded in the shared ledger database."
              action={
                <span
                  className={`${styles.ingestionState ?? ''} ${TONE_CLASS[summary.tone] ?? ''}`}
                >
                  <span className={styles.stateDot} aria-hidden="true" />
                  {summary.label}
                </span>
              }
            />
            <PanelBody>
              <div
                className={`${styles.statusBanner ?? ''} ${BANNER_CLASS[summary.tone] ?? ''}`}
                role="status"
              >
                <span className={styles.statusBannerIcon}>
                  <SummaryIcon size={17} />
                </span>
                <div>
                  <p className={styles.statusBannerTitle}>{summary.label}</p>
                  <p className={styles.statusBannerDetail}>{summary.detail}</p>
                </div>
              </div>

              <div className={styles.workerGrid}>
                <div className={styles.workerCell}>
                  <p className={styles.workerCellLabel}>Next cursor ledger</p>
                  <p className={`${styles.workerCellValue} tnum`}>
                    {cursor?.nextLedger != null
                      ? groupDecimalString(String(cursor.nextLedger))
                      : '—'}
                  </p>
                </div>
                <div className={styles.workerCell}>
                  <p className={styles.workerCellLabel}>RPC latest ledger</p>
                  <p className={`${styles.workerCellValue} tnum`}>
                    {cursor?.latestLedger != null
                      ? groupDecimalString(String(cursor.latestLedger))
                      : '—'}
                  </p>
                </div>
                <div className={styles.workerCell}>
                  <p className={styles.workerCellLabel}>RPC oldest retained</p>
                  <p className={`${styles.workerCellValue} tnum`}>
                    {cursor?.oldestLedger != null
                      ? groupDecimalString(String(cursor.oldestLedger))
                      : '—'}
                  </p>
                </div>
                <div className={styles.workerCell}>
                  <p className={styles.workerCellLabel}>Last polled</p>
                  <p className={styles.workerCellValue}>
                    {cursor?.lastPolledAt
                      ? formatRelativeTime(cursor.lastPolledAt, nowMs)
                      : 'Never'}
                  </p>
                </div>
                <div className={styles.workerCell}>
                  <p className={styles.workerCellLabel}>Last poll status</p>
                  <p className={styles.workerCellValue}>{cursor?.lastStatus ?? '—'}</p>
                </div>
                <div className={styles.workerCell}>
                  <p className={styles.workerCellLabel}>Last error code</p>
                  <p className={styles.workerCellValue}>{cursor?.lastErrorCode ?? 'None'}</p>
                </div>
              </div>

              {cursor?.lastPolledAt ? (
                <p className={ui.fieldHint} style={{ marginTop: '0.85rem' }}>
                  Last poll recorded {formatDateTime(cursor.lastPolledAt)}.{' '}
                  {cursor.nextLedger === null
                    ? 'The cursor has not been initialized yet.'
                    : `Cursor last advanced or initialized ${formatDateTime(cursor.updatedAt)}.`}
                </p>
              ) : null}

              {!enabled ? (
                <p className={ui.fieldHint} style={{ marginTop: '0.85rem' }}>
                  Ingestion is disabled in configuration, so the worker does not poll Stellar RPC.
                </p>
              ) : null}
            </PanelBody>
          </Panel>

          <Panel>
            <PanelHeader
              title="Boundaries"
              subtitle="What this deployment does and deliberately does not do."
            />
            <PanelBody>
              <div className={styles.boundaryGrid}>
                {BOUNDARIES.map(({ title, copy, Icon }) => (
                  <div key={title} className={styles.boundaryItem}>
                    <span className={styles.boundaryIcon}>
                      <Icon size={17} />
                    </span>
                    <p className={styles.boundaryTitle}>{title}</p>
                    <p className={styles.boundaryCopy}>{copy}</p>
                  </div>
                ))}
              </div>
            </PanelBody>
          </Panel>
        </div>

        <div className={styles.detailStack}>
          <Panel>
            <PanelHeader
              title="Configuration"
              subtitle="Validated server-side from server-only environment variables."
            />
            <PanelBody>
              <dl className={ui.kvList}>
                <div className={ui.kvRow}>
                  <dt>Network</dt>
                  <dd>
                    <span className={`${ui.badge} ${ui.badgePaid ?? ''}`}>Stellar testnet</span>
                  </dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Pooled contract</dt>
                  <dd className={styles.kvStack}>
                    <span className={`${styles.kvMono} mono`} title={status.contractId}>
                      {truncateMiddle(status.contractId, 10, 8)}
                    </span>
                    <span className={styles.kvActions}>
                      <CopyButton
                        value={status.contractId}
                        compact
                        label="Copy pooled contract ID"
                      />
                      <a
                        href={stellarExpertContractUrl(status.contractId)}
                        target="_blank"
                        rel="noreferrer noopener"
                        className={styles.expertLink}
                        aria-label="View pooled contract on Stellar Expert"
                      >
                        <ExternalLinkIcon size={13} />
                      </a>
                    </span>
                  </dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Asset SAC</dt>
                  <dd className={styles.kvStack}>
                    <span className={`${styles.kvMono} mono`} title={status.assetContractId}>
                      {truncateMiddle(status.assetContractId, 10, 8)}
                    </span>
                    <span className={styles.kvActions}>
                      <CopyButton
                        value={status.assetContractId}
                        compact
                        label="Copy asset contract ID"
                      />
                      <a
                        href={stellarExpertContractUrl(status.assetContractId)}
                        target="_blank"
                        rel="noreferrer noopener"
                        className={styles.expertLink}
                        aria-label="View asset contract on Stellar Expert"
                      >
                        <ExternalLinkIcon size={13} />
                      </a>
                    </span>
                  </dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>RPC URL</dt>
                  <dd className={`${styles.kvMono} mono`}>{status.rpcUrl}</dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Ingestion enabled</dt>
                  <dd>{enabled ? 'Yes' : 'No'}</dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Poll interval</dt>
                  <dd>{pollIntervalLabel}</dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Confirmation lag</dt>
                  <dd>
                    {confirmationLag} ledger{confirmationLag === 1 ? '' : 's'}
                  </dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Stream key</dt>
                  <dd className={styles.kvStack}>
                    <span className={`${styles.kvMono} mono`}>{streamKey}</span>
                    <span className={styles.kvActions}>
                      <CopyButton value={streamKey} compact label="Copy stream key" />
                    </span>
                  </dd>
                </div>
              </dl>
            </PanelBody>
          </Panel>

          <div className={styles.infoCard}>
            <h2 className={styles.infoTitle}>Operator session</h2>
            <ul className={styles.infoList}>
              <li>
                <LockIcon size={15} />
                <span>
                  The browser holds only an HMAC-signed HttpOnly session cookie. The API bearer
                  token stays in server-side environment configuration.
                </span>
              </li>
              <li>
                <ShieldIcon size={15} />
                <span>
                  All product API calls run server-side from this Next.js app to the Fastify API
                  with the server-only bearer token. No token or secret is exposed to client
                  JavaScript.
                </span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </>
  );
}
