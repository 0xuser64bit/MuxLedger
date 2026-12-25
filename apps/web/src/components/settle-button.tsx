'use client';

import { useState } from 'react';

import { describeFailure, withTestAccount } from '../lib/client/testnet';
import { useRefreshWhile } from '../lib/client/use-refresh-while';
import { stellarExpertTxUrl } from '../lib/console';
import { ButtonLabel } from './button-label';
import { AlertIcon } from './icons';
import ui from './ui.module.css';

type State =
  | { readonly step: 'idle' | 'working' }
  | { readonly step: 'sent'; readonly hash: string }
  | { readonly step: 'failed'; readonly message: string; readonly hash: string | null };

/**
 * Signs `settle` with a throwaway account, which works because the contract
 * decides where the money goes and does not care who asks.
 */
export function SettleButton({
  treasuryId,
  assetContractId,
  recordedTxHashes,
  nothingToSettle,
}: {
  readonly treasuryId: string;
  readonly assetContractId: string;
  readonly recordedTxHashes: readonly string[];
  readonly nothingToSettle: boolean;
}) {
  const [state, setState] = useState<State>({ step: 'idle' });
  const hash = state.step === 'sent' || state.step === 'failed' ? state.hash : null;
  const unrecorded = hash !== null && !recordedTxHashes.includes(hash);
  const recording = state.step === 'sent' && unrecorded;
  const busy = state.step === 'working' || recording;
  const slow = useRefreshWhile(unrecorded);
  // An unconfirmed transaction that shows up in the ledger went through after all.
  const settled = state.step === 'sent' || (hash !== null && !unrecorded);

  async function settle() {
    if (busy || nothingToSettle) {
      return;
    }
    setState({ step: 'working' });
    try {
      const { hash } = await withTestAccount((signer, client) =>
        client.settle(signer, { treasuryId, assetContractId }),
      );
      setState({ step: 'sent', hash });
    } catch (error) {
      const { message, unconfirmedHash } = describeFailure(error);
      setState({ step: 'failed', message, hash: unconfirmedHash });
    }
  }

  return (
    <div className={ui.formGrid}>
      <div>
        <button
          type="button"
          className={`${ui.btn} ${ui.btnPrimary}`}
          aria-disabled={busy || nothingToSettle}
          onClick={() => void settle()}
        >
          <ButtonLabel pending={state.step === 'working'} pendingText="Settling on Stellar…">
            Settle now
          </ButtonLabel>
        </button>
      </div>
      <div aria-live="polite" className={ui.liveRegion}>
        {settled ? (
          <p className={ui.formSuccess}>
            <span>
              {!recording
                ? 'Settled. '
                : slow
                  ? 'Confirmed on Stellar, but the ledger has not recorded it yet. It will show here by itself. '
                  : 'Confirmed. Waiting for the ledger to record it. '}
              {hash ? <TransactionLink hash={hash} /> : null}
            </span>
          </p>
        ) : state.step === 'failed' ? (
          <p className={ui.formError}>
            <AlertIcon size={16} />
            <span>
              {state.message} {hash ? <TransactionLink hash={hash} /> : null}
            </span>
          </p>
        ) : nothingToSettle ? (
          <p className={ui.fieldHint}>The contract holds nothing above what it keeps back.</p>
        ) : null}
      </div>
    </div>
  );
}

function TransactionLink({ hash }: { readonly hash: string }) {
  return (
    <a
      href={stellarExpertTxUrl(hash)}
      target="_blank"
      rel="noreferrer noopener"
      className={ui.rowLink}
    >
      View transaction
      <span className="srOnly"> (opens in a new tab)</span>
    </a>
  );
}
