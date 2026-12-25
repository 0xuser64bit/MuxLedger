import type { OperatorEnv } from '../../config/env';
import { createApiClient, type ApiClient, type ApiClientError } from '../api-client';
import { log } from './log';

/** A missing record or a rejected form is normal use. The rest is for the operator to fix. */
function isExpected({ kind, status }: ApiClientError): boolean {
  return kind === 'http' && status !== null && status < 500 && status !== 401;
}

function logFailure(error: ApiClientError, { method }: { readonly method: string }): void {
  if (!isExpected(error)) {
    log('error', 'api.request_failed', {
      method,
      kind: error.kind,
      status: error.status,
      code: error.code,
      apiRequestId: error.requestId,
    });
  }
}

/** Builds the server-side API client from validated operator configuration. */
export function createOperatorApiClient(
  env: Pick<OperatorEnv, 'API_BASE_URL' | 'API_ACCESS_TOKEN'>,
): ApiClient {
  return createApiClient({
    baseUrl: env.API_BASE_URL,
    token: env.API_ACCESS_TOKEN,
    onFailure: logFailure,
  });
}
