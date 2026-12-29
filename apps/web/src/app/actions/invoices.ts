'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { assetBook } from '../../config/env';
import type { ActionState } from '../../lib/action-state';
import { parseInvoiceForm, parseInvoiceIdField } from '../../lib/server/action-validation';
import { READ_ONLY_DEMO_MESSAGE, requireOperatorAction } from '../../lib/server/auth';
import { safeActionError } from '../../lib/server/console';
import { createOperatorApiClient } from '../../lib/server/operator-api';

export async function createInvoiceAction(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const auth = await requireOperatorAction('/invoices/new');
  if (!auth.allowed) {
    return { status: 'error', message: READ_ONLY_DEMO_MESSAGE };
  }
  const env = auth.env;
  const parsed = parseInvoiceForm(formData, assetBook(env));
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

  revalidatePath('/overview');
  revalidatePath('/invoices');
  revalidatePath('/destinations');
  revalidatePath('/customers');
  revalidatePath(`/customers/${invoice.customerId}`);
  redirect(`/invoices/${invoice.id}`);
}

export async function issueInvoiceDestinationAction(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const invoiceId = parseInvoiceIdField(formData);
  const auth = await requireOperatorAction(
    invoiceId === null ? '/invoices' : `/invoices/${invoiceId}`,
  );
  if (!auth.allowed) {
    return { status: 'error', message: READ_ONLY_DEMO_MESSAGE };
  }
  if (invoiceId === null) {
    return { status: 'error', message: 'That invoice reference is invalid.' };
  }

  const api = createOperatorApiClient(auth.env);
  try {
    await api.createDestination({ invoiceId });
  } catch (error) {
    return { status: 'error', message: safeActionError(error) };
  }

  revalidatePath('/overview');
  revalidatePath('/invoices');
  revalidatePath(`/invoices/${invoiceId}`);
  revalidatePath('/destinations');
  revalidatePath('/customers');
  return {
    status: 'success',
    message: 'Address issued.',
  };
}
