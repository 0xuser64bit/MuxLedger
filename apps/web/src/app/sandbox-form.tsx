'use client';

import { useActionState, useState } from 'react';

import { SubmitButton } from '../components/submit-button';
import { keepFormValues } from '../lib/client/keep-form-values';
import { isCircleUsdc } from '../lib/client/testnet';
import { createSandboxInvoiceAction } from './actions/sandbox';
import styles from './landing.module.css';

interface SandboxAsset {
  readonly code: string;
  /** Empty for the main asset. */
  readonly contractId: string;
}

export function SandboxForm({
  assets,
  payFromBase,
}: {
  readonly assets: readonly [SandboxAsset, ...SandboxAsset[]];
  /** Whether Circle's USDC can also come from Base. */
  readonly payFromBase: boolean;
}) {
  const [contractId, setContractId] = useState(assets[0].contractId);
  const chosen = assets.find((asset) => asset.contractId === contractId) ?? assets[0];
  const [state, action] = useActionState(createSandboxInvoiceAction, {
    status: 'idle',
    message: null,
  });
  const failed = state.status === 'error';
  const usdc = payFromBase ? assets.find((asset) => isCircleUsdc(asset.contractId)) : undefined;
  return (
    <form action={action} onReset={keepFormValues} className={styles.sandbox}>
      <label htmlFor="sandbox-amount" className={styles.sandboxLabel}>
        Bill yourself something
      </label>
      <div className={styles.sandboxRow}>
        <div className={styles.sandboxField}>
          <input
            id="sandbox-amount"
            name="amount"
            inputMode="decimal"
            autoComplete="off"
            defaultValue="25"
            maxLength={16}
            required
            aria-invalid={failed || undefined}
            aria-describedby="sandbox-note"
          />
          {assets.length === 1 ? (
            <span aria-hidden="true">{chosen.code}</span>
          ) : (
            <select
              name="asset"
              aria-label="Asset"
              value={contractId}
              onChange={(event) => setContractId(event.target.value)}
            >
              {assets.map((asset) => (
                <option key={asset.contractId} value={asset.contractId}>
                  {asset.code}
                </option>
              ))}
            </select>
          )}
        </div>
        <SubmitButton variant="secondary" pendingText="Creating…">
          Create the invoice
        </SubmitButton>
      </div>
      {failed ? (
        <p id="sandbox-note" className={styles.sandboxNote} role="alert">
          {state.message}
        </p>
      ) : (
        <p id="sandbox-note" className={styles.sandboxNote}>
          Then pay it in one click. Free testnet {chosen.code}, no wallet.
          {usdc === undefined
            ? null
            : usdc === chosen
              ? ' You can pay from Base too.'
              : ` Choose ${usdc.code} to pay from Base.`}
        </p>
      )}
    </form>
  );
}
