import {
  pino,
  stdTimeFunctions,
  type DestinationStream,
  type Logger,
  type LoggerOptions,
} from 'pino';

import type { Env } from '../config/env.js';

export type { Logger } from 'pino';

type LoggerConfig = Pick<Env, 'NODE_ENV' | 'LOG_LEVEL'>;

/**
 * Logs the route, not the address: the ID in a checkout address is what opens
 * it, and searches contain customer names.
 */
function serializeRequest(request: {
  readonly method?: string;
  readonly routeOptions?: { readonly url?: string | undefined };
}): Record<string, unknown> {
  return { method: request.method, route: request.routeOptions?.url ?? 'unknown' };
}

const REDACT_PATHS = [
  'authorization',
  'cookie',
  'password',
  'secret',
  'token',
  'privateKey',
  'seed',
  'mnemonic',
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
  '*.authorization',
  '*.cookie',
  '*.password',
  '*.secret',
  '*.token',
  '*.privateKey',
  '*.seed',
  '*.mnemonic',
];

/**
 * Creates the API/worker structured logger. Secrets in known credential fields
 * are redacted before serialization; callers must still avoid logging raw
 * untrusted payloads or credentials outside these paths.
 */
export function createLogger(config: LoggerConfig, destination?: DestinationStream): Logger {
  const options: LoggerOptions = {
    level: config.LOG_LEVEL,
    base: {
      service: 'muxledger-api',
      env: config.NODE_ENV,
    },
    timestamp: stdTimeFunctions.isoTime,
    serializers: { req: serializeRequest },
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
  };

  // Synchronous stdout writes ensure final shutdown/error log lines are not
  // dropped when a short-lived CLI or worker process exits.
  const stream: DestinationStream = destination ?? pino.destination({ dest: 1, sync: true });

  return pino(options, stream);
}
