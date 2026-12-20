import { NextResponse, type NextRequest } from 'next/server';

import { loadOperatorEnv, type OperatorEnv } from './config/env';
import { SESSION_COOKIE_NAME, safeNextPath, verifySessionToken } from './lib/server/session';

let cachedEnv: OperatorEnv | null | undefined;

function getOperatorEnv(): OperatorEnv | null {
  if (cachedEnv === undefined) {
    try {
      cachedEnv = loadOperatorEnv();
    } catch {
      cachedEnv = null;
    }
  }
  return cachedEnv;
}

function redirectToLogin(request: NextRequest): NextResponse {
  const url = request.nextUrl.clone();
  const nextPath = safeNextPath(`${request.nextUrl.pathname}${request.nextUrl.search}`);
  url.pathname = '/login';
  url.search = '';
  if (nextPath !== '/') {
    url.searchParams.set('next', nextPath);
  }
  return NextResponse.redirect(url);
}

/**
 * Redirects unauthenticated console navigation to the login page while
 * preserving the requested path as a validated post-login destination.
 * Server actions and other non-document requests continue to be guarded by
 * the console layout/pages/actions themselves.
 */
export function proxy(request: NextRequest): NextResponse {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return NextResponse.next();
  }

  const env = getOperatorEnv();
  if (env === null) {
    return redirectToLogin(request);
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!verifySessionToken(token, { secret: env.SESSION_SECRET })) {
    return redirectToLogin(request);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/',
    '/invoices/:path*',
    '/customers/:path*',
    '/destinations/:path*',
    '/payments/:path*',
    '/network/:path*',
  ],
};
