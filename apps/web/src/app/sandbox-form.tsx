'use client';

import { useActionState } from 'react';

import { SubmitButton } from '../components/submit-button';
import { createSandboxInvoiceAction } from './actions/sandbox';
import styles from './landing.module.css';

export function SandboxForm({ assetCode }: { readonly assetCode: string }) {
  const [state, action] = useActionState(createSandboxInvoiceAction, {
    status: 'idle',
    message: null,
  });
  const failed = state.status === 'error';
  return (
    <form action={action} className={styles.sandbox}>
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
          <span aria-hidden="true">{assetCode}</span>
        </div>
        <SubmitButton pendingText="Creating…">Create the invoice</SubmitButton>
      </div>
      <p id="sandbox-note" className={styles.sandboxNote} role={failed ? 'alert' : undefined}>
        {failed ? state.message : 'Then pay it in one click. Free testnet XLM, no wallet.'}
      </p>
    </form>
  );
}
