import type { OperatorEnv } from '../../config/env';
import { createApiClient, type ApiClient } from '../api-client';

/** Builds the server-side API client from validated operator configuration. */
export function createOperatorApiClient(
  env: Pick<OperatorEnv, 'API_BASE_URL' | 'API_ACCESS_TOKEN'>,
): ApiClient {
  return createApiClient({
    baseUrl: env.API_BASE_URL,
    token: env.API_ACCESS_TOKEN,
  });
}
