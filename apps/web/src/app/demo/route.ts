import { NextResponse } from 'next/server';

import { loadOperatorEnv } from '../../config/env';
import {
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  signSessionToken,
} from '../../lib/server/session';

export const dynamic = 'force-dynamic';

/**
 * Starts an anonymous read-only demo session when DEMO_READ_ONLY_ENABLED=true.
 * The signed cookie can only read console pages: every mutation action rejects
 * read-only sessions. The API bearer token never leaves the server.
 */
export function GET(request: Request): NextResponse {
  let env;
  try {
    env = loadOperatorEnv();
  } catch {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  if (!env.DEMO_READ_ONLY_ENABLED) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  const response = NextResponse.redirect(new URL('/', request.url));
  const token = signSessionToken({ secret: env.SESSION_SECRET, readOnly: true });
  response.cookies.set(
    SESSION_COOKIE_NAME,
    token,
    sessionCookieOptions(env.NODE_ENV === 'production'),
  );
  response.headers.set('cache-control', 'no-store');
  return response;
}
