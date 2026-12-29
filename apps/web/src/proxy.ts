import { randomBytes } from 'node:crypto';

import { NextResponse, type NextRequest } from 'next/server';

import { loadOperatorEnv, type OperatorEnv } from './config/env';
import { contentSecurityPolicy } from './lib/server/csp';
import {
  CONSOLE_HOME,
  SESSION_COOKIE_NAME,
  safeNextPath,
  verifySessionToken,
} from './lib/server/session';

function redirectToLogin(request: NextRequest): NextResponse {
  const url = request.nextUrl.clone();
  const nextPath = safeNextPath(`${request.nextUrl.pathname}${request.nextUrl.search}`);
  url.pathname = '/login';
  url.search = '';
  if (nextPath !== CONSOLE_HOME) {
    url.searchParams.set('next', nextPath);
  }
  return NextResponse.redirect(url);
}

const CONSOLE_PATH = /^\/(overview|invoices|customers|destinations|payments|books|network)(\/|$)/;

/** Continues to the page. Next.js reads the nonce from the request header and adds it to its scripts. */
function continueWithPolicy(request: NextRequest): NextResponse {
  const nonce = randomBytes(16).toString('base64');
  const policy = contentSecurityPolicy(nonce, {
    development: process.env.NODE_ENV === 'development',
    payFromBase: Boolean(process.env.CCTP_RECEIVER_ID),
  });
  const headers = new Headers(request.headers);
  headers.set('content-security-policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', policy);
  return response;
}

/**
 * Sets the script policy on every page, and redirects unauthenticated console
 * navigation to the login page while preserving the requested path as a
 * validated post-login destination. Server actions and other non-document
 * requests are guarded by the console layout, pages and actions themselves.
 */
export function proxy(request: NextRequest): NextResponse {
  const isRead = request.method === 'GET' || request.method === 'HEAD';
  if (!isRead || !CONSOLE_PATH.test(request.nextUrl.pathname)) {
    return continueWithPolicy(request);
  }

  let env: OperatorEnv;
  try {
    env = loadOperatorEnv();
  } catch {
    return redirectToLogin(request);
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!verifySessionToken(token, { secret: env.SESSION_SECRET })) {
    return redirectToLogin(request);
  }

  return continueWithPolicy(request);
}

export const config = {
  // Everything but the build output, which is static and the same for everyone.
  matcher: ['/((?!_next/static|_next/image).*)'],
};
