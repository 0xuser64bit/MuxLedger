'use client';

import { useActionState } from 'react';

import { issueInvoiceDestinationAction } from '../../app/actions/invoices';
import type { ActionState } from '../../lib/action-state';
import { useFocusOnActionError } from '../../lib/client/use-focus-on-action-error';
import { PlusIcon } from '../icons';
import { SubmitButton } from '../submit-button';
import { FormError, FormSuccess } from '../ui';
import styles from '../forms.module.css';

const INITIAL_STATE: ActionState = { status: 'idle', message: null };

export function IssueDestinationButton({ invoiceId }: { readonly invoiceId: string }) {
  const [state, formAction] = useActionState(issueInvoiceDestinationAction, INITIAL_STATE);
  useFocusOnActionError(state);

  return (
    <form action={formAction} className={styles.inlineForm}>
      <input type="hidden" name="invoiceId" value={invoiceId} />
      {state.status === 'error' && state.message ? <FormError message={state.message} /> : null}
      {state.status === 'success' && state.message ? <FormSuccess message={state.message} /> : null}
      <div className={styles.inlineActions}>
        <SubmitButton variant="accent" pendingText="Issuing destination…">
          <PlusIcon size={16} />
          Issue destination now
        </SubmitButton>
      </div>
    </form>
  );
}
