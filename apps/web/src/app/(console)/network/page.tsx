import { CopyButton } from '../../../components/copy-button';
import { ExplorerIconLink } from '../../../components/explorer-link';
import {
  AlertIcon,
  CheckIcon,
  ClockIcon,
  LockIcon,
  NetworkIcon,
  ShieldIcon,
} from '../../../components/icons';
import { LoadError } from '../../../components/load-error';
import { RefreshButton } from '../../../components/refresh-button';
import { PageHeader, Panel, PanelBody, PanelHeader } from '../../../components/ui';
import ui from '../../../components/ui.module.css';
import {
  formatDateTime,
  formatRelativeTime,
  groupDecimalString,
  truncateMiddle,
} from '../../../lib/amount';
import type { OperatorStatus } from '../../../lib/api-client';
import {
  stellarExpertContractUrl,
  summarizeIngestion,
  type IngestionTone,
} from '../../../lib/console';
import { loadConsoleContext } from '../../../lib/server/console';
import styles from '../pages.module.css';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'System' };

const BANNER_CLASS: Readonly<Record<IngestionTone, string>> = {
  ok: styles.bannerOk ?? '',
  warn: styles.bannerWarn ?? '',
  danger: styles.bannerDanger ?? '',
  neutral: styles.bannerNeutral ?? '',
};

const BOUNDARIES = [
  {
    title: 'One balance',
    copy: 'All addresses share one contract balance. The books page compares that balance with the recorded payments after every read.',
    Icon: ShieldIcon,
  },
  {
    title: 'No keys here',
    copy: 'The server holds no private key and submits nothing. Payers, settlements and refunds are signed in a wallet.',
    Icon: LockIcon,
  },
  {
    title: 'Nothing taken on trust',
    copy: 'Each event is checked against its transaction before it counts. If data is malformed or missing, reading stops instead of guessing.',
    Icon: NetworkIcon,
  },
  {
    title: 'Counted once',
    copy: 'Every payment is keyed by its event ID, so reading the same ledger twice changes nothing.',
    Icon: CheckIcon,
  },
] as const;

export default async function NetworkPage() {
  const { api, assets } = await loadConsoleContext();

  let status;
  try {
    status = await api.getStatus();
  } catch (caught) {
    return <LoadError title="System" error={caught} />;
  }

  const nowMs = Date.now();
  const summary = summarizeIngestion(status, nowMs);
  const { enabled, pollIntervalMs, confirmationLag, streams } = status.ingestion;
  const SummaryIcon =
    summary.tone === 'ok' ? ShieldIcon : summary.tone === 'neutral' ? ClockIcon : AlertIcon;
  const pollIntervalLabel =
    pollIntervalMs % 1000 === 0 ? `${pollIntervalMs / 1000} seconds` : `${pollIntervalMs} ms`;

  return (
    <>
      <PageHeader
        title="System"
        description="How the chain is being read, and what this deployment is set up to read."
        actions={<RefreshButton />}
      />

      <div className={styles.detailGrid}>
        <div className={styles.detailStack}>
          <Panel>
            <PanelHeader title="Chain reader" />
            <PanelBody>
              <div className={`${styles.statusBanner} ${BANNER_CLASS[summary.tone]}`}>
                <span className={styles.statusBannerIcon}>
                  <SummaryIcon size={17} />
                </span>
                <div>
                  <p className={styles.statusBannerTitle}>
                    {summary.label}
                    {summary.tone !== 'ok' && streams.length > 1
                      ? ` (${assets.of(summary.stream.assetContractId)?.code})`
                      : null}
                  </p>
                  <p className={styles.statusBannerDetail}>{summary.detail}</p>
                </div>
              </div>

              {streams.map((stream) => (
                <StreamDetails
                  key={stream.streamKey}
                  title={streams.length > 1 ? assets.of(stream.assetContractId)?.code : undefined}
                  cursor={stream.cursor}
                  nowMs={nowMs}
                />
              ))}

              {!enabled ? (
                <p className={ui.fieldHint} style={{ marginTop: '0.85rem' }}>
                  Ingestion is disabled in configuration, so the worker does not poll Stellar RPC.
                </p>
              ) : null}
            </PanelBody>
          </Panel>

          <Panel>
            <PanelHeader title="How payments are checked" />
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
            <PanelHeader title="Configuration" />
            <PanelBody>
              <dl className={ui.kvList}>
                <div className={ui.kvRow}>
                  <dt>Network</dt>
                  <dd>Stellar testnet</dd>
                </div>
                <div className={ui.kvRow}>
                  <dt>Treasury contract</dt>
                  <dd className={styles.kvStack}>
                    <span className={`${styles.kvMono} mono`} title={status.contractId}>
                      {truncateMiddle(status.contractId, 10, 8)}
                    </span>
                    <span className={styles.kvActions}>
                      <CopyButton
                        value={status.contractId}
                        compact
                        label="Copy treasury contract ID"
                      />
                      <ExplorerIconLink
                        href={stellarExpertContractUrl(status.contractId)}
                        label="View treasury contract on Stellar Expert"
                      />
                    </span>
                  </dd>
                </div>
                {streams.map(({ assetContractId }) => {
                  const code = assets.of(assetContractId)?.code ?? 'asset';
                  return (
                    <div key={assetContractId} className={ui.kvRow}>
                      <dt>{code} contract</dt>
                      <dd className={styles.kvStack}>
                        <span className={`${styles.kvMono} mono`} title={assetContractId}>
                          {truncateMiddle(assetContractId, 10, 8)}
                        </span>
                        <span className={styles.kvActions}>
                          <CopyButton
                            value={assetContractId}
                            compact
                            label={`Copy ${code} contract ID`}
                          />
                          <ExplorerIconLink
                            href={stellarExpertContractUrl(assetContractId)}
                            label={`View ${code} contract on Stellar Expert`}
                          />
                        </span>
                      </dd>
                    </div>
                  );
                })}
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
              </dl>
            </PanelBody>
          </Panel>
        </div>
      </div>
    </>
  );
}

/** How far the reader of one asset has come. */
function StreamDetails({
  title,
  cursor,
  nowMs,
}: {
  readonly title: string | undefined;
  readonly cursor: OperatorStatus['ingestion']['streams'][number]['cursor'];
  readonly nowMs: number;
}) {
  return (
    <section className={styles.stream}>
      {title === undefined ? null : <h3 className={styles.streamTitle}>{title}</h3>}
      <div className={styles.workerGrid}>
        <div className={styles.workerCell}>
          <p className={styles.workerCellLabel}>Next cursor ledger</p>
          <p className={`${styles.workerCellValue} tnum`}>
            {cursor?.nextLedger != null ? groupDecimalString(String(cursor.nextLedger)) : 'None'}
          </p>
        </div>
        <div className={styles.workerCell}>
          <p className={styles.workerCellLabel}>RPC latest ledger</p>
          <p className={`${styles.workerCellValue} tnum`}>
            {cursor?.latestLedger != null
              ? groupDecimalString(String(cursor.latestLedger))
              : 'None'}
          </p>
        </div>
        <div className={styles.workerCell}>
          <p className={styles.workerCellLabel}>RPC oldest retained</p>
          <p className={`${styles.workerCellValue} tnum`}>
            {cursor?.oldestLedger != null
              ? groupDecimalString(String(cursor.oldestLedger))
              : 'None'}
          </p>
        </div>
        <div className={styles.workerCell}>
          <p className={styles.workerCellLabel}>Last polled</p>
          <p className={styles.workerCellValue}>
            {cursor?.lastPolledAt ? formatRelativeTime(cursor.lastPolledAt, nowMs) : 'Never'}
          </p>
        </div>
        <div className={styles.workerCell}>
          <p className={styles.workerCellLabel}>Last poll status</p>
          <p className={styles.workerCellValue}>{cursor?.lastStatus ?? 'None'}</p>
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
    </section>
  );
}
