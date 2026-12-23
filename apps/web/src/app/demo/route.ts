import { NextResponse, type NextRequest } from 'next/server';

import { loadOperatorEnv } from '../../config/env';
import {
  SESSION_COOKIE_NAME,
  safeNextPath,
  sessionCookieOptions,
  signSessionToken,
  verifySessionToken,
} from '../../lib/server/session';

export const dynamic = 'force-dynamic';

/**
 * Starts an anonymous read-only demo session when DEMO_READ_ONLY_ENABLED=true.
 * The signed cookie can only read console pages: every mutation action rejects
 * read-only sessions. The API bearer token never leaves the server.
 */
export function GET(request: NextRequest): NextResponse {
  let env;
  try {
    env = loadOperatorEnv();
  } catch {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  if (!env.DEMO_READ_ONLY_ENABLED) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  const nextPath = safeNextPath(new URL(request.url).searchParams.get('next'));
  const response = NextResponse.redirect(new URL(nextPath, request.url));
  const current = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value, {
    secret: env.SESSION_SECRET,
  });
  if (current && current.readOnly !== true) {
    // Following a demo link must not sign an operator out.
    return response;
  }
  const token = signSessionToken({ secret: env.SESSION_SECRET, readOnly: true });
  response.cookies.set(
    SESSION_COOKIE_NAME,
    token,
    sessionCookieOptions(env.NODE_ENV === 'production'),
  );
  response.headers.set('cache-control', 'no-store');
  return response;
}
