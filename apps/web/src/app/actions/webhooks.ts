'use server';

import { revalidatePath } from 'next/cache';

import type { ActionState } from '../../lib/action-state';
import { READ_ONLY_DEMO_MESSAGE, requireOperatorAction } from '../../lib/server/auth';
import { safeActionError } from '../../lib/server/console';
import { createOperatorApiClient } from '../../lib/server/operator-api';

export async function retryWebhookAction(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const auth = await requireOperatorAction('/books');
  if (!auth.allowed) {
    return { status: 'error', message: READ_ONLY_DEMO_MESSAGE };
  }
  const id = formData.get('deliveryId');
  if (typeof id !== 'string' || !/^msg_[0-9a-f-]{36}$/.test(id)) {
    return { status: 'error', message: 'That delivery could not be found.' };
  }

  try {
    await createOperatorApiClient(auth.env).retryWebhookDelivery(id);
  } catch (error) {
    return { status: 'error', message: safeActionError(error) };
  }
  revalidatePath('/books');
  return { status: 'success', message: null };
}
