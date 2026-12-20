'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import type { ActionState } from '../../lib/action-state';
import { parseInvoiceForm, parseInvoiceIdField } from '../../lib/server/action-validation';
import { requireOperatorEnv } from '../../lib/server/auth';
import { safeActionError } from '../../lib/server/console';
import { createOperatorApiClient } from '../../lib/server/operator-api';

export async function createInvoiceAction(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const env = await requireOperatorEnv('/invoices/new');
  const parsed = parseInvoiceForm(formData, env.ASSET_DECIMALS);
  if (!parsed.ok) {
    return {
      status: 'error',
      message: 'Check the highlighted fields.',
      fieldErrors: parsed.fieldErrors,
    };
  }

  const api = createOperatorApiClient(env);
  let invoice;
  try {
    invoice = await api.createInvoice(parsed.data);
  } catch (error) {
    return { status: 'error', message: safeActionError(error) };
  }

  revalidatePath('/');
  revalidatePath('/invoices');
  revalidatePath('/customers');
  revalidatePath(`/customers/${invoice.customerId}`);
  redirect(`/invoices/${invoice.id}`);
}

export async function issueInvoiceDestinationAction(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const invoiceId = parseInvoiceIdField(formData);
  const env = await requireOperatorEnv(invoiceId === null ? '/invoices' : `/invoices/${invoiceId}`);
  if (invoiceId === null) {
    return { status: 'error', message: 'That invoice reference is invalid.' };
  }

  const api = createOperatorApiClient(env);
  let destination;
  try {
    destination = await api.createDestination({ invoiceId });
  } catch (error) {
    return { status: 'error', message: safeActionError(error) };
  }

  revalidatePath('/');
  revalidatePath('/invoices');
  revalidatePath(`/invoices/${invoiceId}`);
  revalidatePath('/destinations');
  revalidatePath('/customers');
  return {
    status: 'success',
    message: 'Payment destination issued.',
    createdId: destination.id,
    createdLabel: destination.address,
  };
}
