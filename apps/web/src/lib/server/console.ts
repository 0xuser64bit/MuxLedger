import { assetDisplayConfig, type OperatorEnv } from '../../config/env';
import { isApiClientError } from '../api-client';
import { requireOperatorEnv } from './auth';
import { createOperatorApiClient } from './operator-api';

export interface ConsoleContext {
  readonly env: OperatorEnv;
  readonly api: ReturnType<typeof createOperatorApiClient>;
  readonly asset: ReturnType<typeof assetDisplayConfig>;
}

/** Loads the authenticated operator session and a configured API client. */
export async function loadConsoleContext(): Promise<ConsoleContext> {
  const env = await requireOperatorEnv();
  return {
    env,
    api: createOperatorApiClient(env),
    asset: assetDisplayConfig(env),
  };
}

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
