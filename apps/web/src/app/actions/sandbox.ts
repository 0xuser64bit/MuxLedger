'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { assetBook, loadOperatorEnv } from '../../config/env';
import type { ActionState } from '../../lib/action-state';
import { COMMA_MESSAGE, compareDecimalStrings, parseAmountToMinor } from '../../lib/amount';
import { parseAssetField } from '../../lib/server/action-validation';
import { safeActionError } from '../../lib/server/console';
import { sandboxRateLimiter } from '../../lib/server/limiters';
import { createOperatorApiClient } from '../../lib/server/operator-api';
import { clientRateLimitKey } from '../../lib/server/rate-limit';
import { SandboxFullError, createSandboxInvoice } from '../../lib/server/sandbox';

const MAX_AMOUNT = '5000';

/** Public: lets a visitor create one invoice to pay. Needs SANDBOX_ENABLED. */
export async function createSandboxInvoiceAction(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const env = loadOperatorEnv();
  if (!env.SANDBOX_ENABLED) {
    return { status: 'error', message: 'Test invoices are turned off on this site.' };
  }

  const asset = parseAssetField(formData, assetBook(env));
  if (asset === null) {
    return { status: 'error', message: 'Choose one of the assets in the list.' };
  }
  const decimals = asset.display?.decimals ?? 0;
  const raw = formData.get('amount');
  const amount = parseAmountToMinor(typeof raw === 'string' ? raw : '', decimals);
  const limit = `${MAX_AMOUNT}${'0'.repeat(decimals)}`;
  if (!amount.ok && amount.reason === 'comma') {
    return { status: 'error', message: COMMA_MESSAGE };
  }
  if (!amount.ok || compareDecimalStrings(amount.amountMinor, limit) > 0) {
    return { status: 'error', message: `Enter an amount above 0 and up to ${MAX_AMOUNT}.` };
  }

  const requestHeaders = await headers();
  const key = clientRateLimitKey((name) => requestHeaders.get(name));
  const decision = sandboxRateLimiter.take(key);
  if (!decision.allowed) {
    const minutes = Math.ceil(decision.retryAfterSeconds / 60);
    return {
      status: 'error',
      message: `You have made 10 test invoices. Try again in ${minutes} min.`,
    };
  }

  let invoiceId: string;
  try {
    invoiceId = await createSandboxInvoice(createOperatorApiClient(env), {
      amountMinor: amount.amountMinor,
      assetContractId: asset.contractId,
    });
  } catch (error) {
    return {
      status: 'error',
      message:
        error instanceof SandboxFullError
          ? 'The sandbox is full. Run your own with pnpm demo.'
          : safeActionError(error),
    };
  }
  redirect(`/pay/${invoiceId}`);
}
