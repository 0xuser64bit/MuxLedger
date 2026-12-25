'use client';

import { useActionState } from 'react';

import { retryWebhookAction } from '../../app/actions/webhooks';
import type { ActionState } from '../../lib/action-state';
import { FormError } from '../form-message';
import { SubmitButton } from '../submit-button';

const INITIAL_STATE: ActionState = { status: 'idle', message: null };

export function RetryWebhookButton({ deliveryId }: { readonly deliveryId: string }) {
  const [state, formAction] = useActionState(retryWebhookAction, INITIAL_STATE);

  return (
    <form action={formAction}>
      <input type="hidden" name="deliveryId" value={deliveryId} />
      {state.status === 'error' && state.message ? <FormError message={state.message} /> : null}
      <SubmitButton pendingText="Queueing…" variant="secondary">
        Send again
      </SubmitButton>
    </form>
  );
}
