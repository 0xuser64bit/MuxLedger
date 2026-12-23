'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { stellarClient, testAccountSigner } from '../lib/client/testnet';
import { stellarExpertTxUrl } from '../lib/console';
import { AlertIcon, ExternalLinkIcon } from './icons';
import { ui } from './ui';

type State =
  | { readonly step: 'idle' | 'working' }
  | { readonly step: 'sent'; readonly hash: string }
  | { readonly step: 'failed'; readonly message: string };

const REFRESH_MS = 2000;

/**
 * Signs `settle` with a throwaway account, which works because the contract
 * decides where the money goes and does not care who asks.
 */
export function SettleButton({
  treasuryId,
  assetContractId,
  recordedTxHashes,
}: {
  readonly treasuryId: string;
  readonly assetContractId: string;
  readonly recordedTxHashes: readonly string[];
}) {
  const router = useRouter();
  const [state, setState] = useState<State>({ step: 'idle' });
  const recording = state.step === 'sent' && !recordedTxHashes.includes(state.hash);
  const busy = state.step === 'working' || recording;

  useEffect(() => {
    if (!recording) {
      return;
    }
    const timer = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [recording, router]);

  async function settle() {
    setState({ step: 'working' });
    try {
      const [client, signer] = await Promise.all([stellarClient(), testAccountSigner()]);
      const { hash } = await client.settle(signer, { treasuryId, assetContractId });
      setState({ step: 'sent', hash });
    } catch (error) {
      setState({
        step: 'failed',
        message: error instanceof Error ? error.message : 'Settling did not go through.',
      });
    }
  }

  return (
    <div className={ui.formGrid}>
      <div>
        <button
          type="button"
          className={`${ui.btn} ${ui.btnPrimary}`}
          disabled={busy}
          onClick={() => void settle()}
        >
          {state.step === 'working' ? 'Settling on Stellar…' : 'Settle now'}
        </button>
      </div>
      <div aria-live="polite">
        {state.step === 'sent' ? (
          <p className={ui.formSuccess}>
            <span>
              {recording ? 'Confirmed. Waiting for the ledger to record it. ' : 'Settled. '}
              <a
                href={stellarExpertTxUrl(state.hash)}
                target="_blank"
                rel="noreferrer noopener"
                className={ui.rowLink}
              >
                View transaction
                <span className="srOnly"> (opens in a new tab)</span>
              </a>{' '}
              <ExternalLinkIcon size={13} style={{ display: 'inline' }} />
            </span>
          </p>
        ) : state.step === 'failed' ? (
          <p className={ui.formError}>
            <AlertIcon size={16} />
            <span>{state.message}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
