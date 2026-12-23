'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import type { ActionState } from '../../lib/action-state';
import { parseDestinationForm } from '../../lib/server/action-validation';
import { READ_ONLY_DEMO_MESSAGE, requireOperatorAction } from '../../lib/server/auth';
import { safeActionError } from '../../lib/server/console';
import { createOperatorApiClient } from '../../lib/server/operator-api';

export async function createDestinationAction(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const auth = await requireOperatorAction('/destinations/new');
  if (!auth.allowed) {
    return { status: 'error', message: READ_ONLY_DEMO_MESSAGE };
  }
  const env = auth.env;
  const parsed = parseDestinationForm(formData);
  if (!parsed.ok) {
    return {
      status: 'error',
      message: 'Check the highlighted fields.',
      fieldErrors: parsed.fieldErrors,
    };
  }

  const api = createOperatorApiClient(env);
  let destination;
  try {
    destination = await api.createDestination(parsed.data);
  } catch (error) {
    return { status: 'error', message: safeActionError(error) };
  }

  revalidatePath('/overview');
  revalidatePath('/destinations');
  revalidatePath('/invoices');
  revalidatePath('/customers');
  redirect(`/destinations/${destination.id}`);
}
