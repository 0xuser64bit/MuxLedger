import { cache } from 'react';

import { assetDisplayConfig, type OperatorEnv } from '../../config/env';
import { isApiClientError } from '../api-client';
import { requireOperatorSession } from './auth';
import { createOperatorApiClient } from './operator-api';

export interface ConsoleContext {
  readonly env: OperatorEnv;
  readonly api: ReturnType<typeof createOperatorApiClient>;
  readonly asset: ReturnType<typeof assetDisplayConfig>;
  readonly readOnly: boolean;
}

/**
 * Loads the authenticated session (operator or read-only demo) and API client,
 * once per request however many components ask.
 */
export const loadConsoleContext = cache(async (): Promise<ConsoleContext> => {
  const { env, readOnly } = await requireOperatorSession();
  return {
    env,
    api: createOperatorApiClient(env),
    asset: assetDisplayConfig(env),
    readOnly,
  };
});

export function safePageError(error: unknown): string {
  if (isApiClientError(error)) {
    return error.message;
  }
  return 'The console could not load this data. Try again shortly.';
}

export function safeActionError(error: unknown): string {
  if (isApiClientError(error)) {
    return error.message;
  }
  return 'The request could not be completed. Try again.';
}
