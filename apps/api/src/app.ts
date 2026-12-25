import { randomUUID } from 'node:crypto';

import Fastify, { type FastifyError } from 'fastify';

import type { Env } from './config/env.js';
import type { DatabaseClient } from './db/client.js';
import { AppError, errorResponse } from './lib/errors.js';
import { createLogger, type Logger } from './lib/logger.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerV1Routes, type ProductRuntime } from './routes/v1.js';

export interface BuildAppOptions {
  config: Env;
  logger?: Logger;
  database: DatabaseClient;
  runtime?: ProductRuntime | undefined;
}

const CLIENT_ERROR_CODES: Readonly<Record<number, { code: string; message: string }>> = {
  400: { code: 'invalid_request', message: 'Invalid request' },
  401: { code: 'unauthorized', message: 'Authentication required' },
  403: { code: 'forbidden', message: 'Forbidden' },
  404: { code: 'not_found', message: 'Not found' },
  409: { code: 'conflict', message: 'Conflict' },
  413: { code: 'payload_too_large', message: 'Payload too large' },
  415: { code: 'unsupported_media_type', message: 'Unsupported media type' },
  429: { code: 'rate_limited', message: 'Too many requests' },
};

function isClientError(error: FastifyError): boolean {
  return typeof error.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 500;
}

/**
 * Builds the Fastify application without opening a port. Tests inject this
 * instance directly; `server.ts` owns process lifecycle and listening. Closing
 * the app closes the injected database client.
 */
export function buildApp({
  config,
  logger = createLogger(config),
  database,
  runtime,
}: BuildAppOptions) {
  const app = Fastify({
    loggerInstance: logger,
    genReqId: () => randomUUID(),
    bodyLimit: 64 * 1024,
    // Node waits forever by default; no request here takes more than moments.
    requestTimeout: 30_000,
  });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });

  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-frame-options', 'DENY');
    reply.header('referrer-policy', 'no-referrer');
    if (request.url === '/v1' || request.url.startsWith('/v1/') || request.url.startsWith('/v1?')) {
      reply.header('cache-control', 'no-store');
    }
    return payload;
  });

  app.addHook('onClose', async () => {
    database.close();
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof AppError) {
      request.log.warn({ code: error.code, statusCode: error.statusCode }, 'request.failed');
      return reply
        .status(error.statusCode)
        .send(errorResponse(error.code, error.message, request.id));
    }

    if (isClientError(error)) {
      const statusCode = error.statusCode as number;
      const mapping = CLIENT_ERROR_CODES[statusCode] ?? {
        code: 'invalid_request',
        message: 'Request could not be processed',
      };
      request.log.warn({ code: error.code, statusCode }, 'request.failed');
      return reply
        .status(statusCode)
        .send(errorResponse(mapping.code, mapping.message, request.id));
    }

    request.log.error({ err: error }, 'request.unhandled_error');
    return reply
      .status(500)
      .send(errorResponse('internal_error', 'An unexpected error occurred', request.id));
  });

  app.setNotFoundHandler((request, reply) => {
    return reply.status(404).send(errorResponse('not_found', 'Route not found', request.id));
  });

  void app.register(registerHealthRoutes, { config, database, now: runtime?.now });
  void app.register(registerV1Routes, { config, database, runtime });

  return app;
}
