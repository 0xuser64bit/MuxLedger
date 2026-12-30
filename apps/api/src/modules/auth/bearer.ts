import { createHash, timingSafeEqual } from 'node:crypto';

import type { FastifyInstance } from 'fastify';

import { errorResponse } from '../../lib/errors.js';

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/** In constant time. Hashing first hides the length too. */
function isBearerAuthorized(header: string | undefined, expectedToken: string): boolean {
  if (typeof header !== 'string' || expectedToken.length === 0) {
    return false;
  }

  const match = /^Bearer ([^\s]+)$/i.exec(header);
  if (!match) {
    return false;
  }

  const provided = match[1] as string;
  return timingSafeEqual(digest(provided), digest(expectedToken));
}

export function registerBearerAuth(app: FastifyInstance, token: string): void {
  app.addHook('onRequest', async (request, reply) => {
    if (!isBearerAuthorized(request.headers.authorization, token)) {
      request.log.warn({ code: 'unauthorized' }, 'request.failed');
      return reply
        .header('www-authenticate', 'Bearer')
        .status(401)
        .send(errorResponse('unauthorized', 'Authentication required', request.id));
    }
  });
}
