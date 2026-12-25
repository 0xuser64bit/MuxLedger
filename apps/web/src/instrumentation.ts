import type { Instrumentation } from 'next';

import { WebEnvValidationError, loadOperatorEnv } from './config/env';
import { publicSiteUrl } from './config/site';
import { log } from './lib/server/log';

/** Runs once when the server starts, so a bad setting shows in the log before a visitor finds it. */
export function register(): void {
  try {
    loadOperatorEnv();
    log('info', 'web.started');
    if (process.env.NODE_ENV === 'production' && publicSiteUrl() === null) {
      log('warn', 'web.site_url_missing');
    }
  } catch (error) {
    log('error', 'web.misconfigured', {
      variables: error instanceof WebEnvValidationError ? error.variables.join(', ') : 'unknown',
    });
  }
}

/** Errors no page handled. The route is logged as its pattern, never with the ID in the link. */
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  const { name, message, digest } = error as Error & { digest?: string };
  log('error', 'web.unhandled_error', {
    name,
    err: message,
    digest,
    method: request.method,
    route: context.routePath,
    routeType: context.routeType,
  });
};
