'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { loadOperatorEnv, type OperatorEnv } from '../../config/env';
import type { LoginActionState } from '../../lib/action-state';
import { loginRateLimiter } from '../../lib/server/login-limiter';
import { clientRateLimitKey } from '../../lib/server/rate-limit';
import {
  SESSION_COOKIE_NAME,
  safeNextPath,
  sessionCookieOptions,
  signSessionToken,
  verifyOperatorPassword,
} from '../../lib/server/session';

/**
 * Validates the operator password against the server-only configuration and
 * issues an HttpOnly session cookie. The API token is never sent to the
 * browser, and neither passwords nor headers are logged.
 */
export async function loginAction(
  _previousState: LoginActionState,
  formData: FormData,
): Promise<LoginActionState> {
  const password = formData.get('password');
  if (typeof password !== 'string' || password.length === 0) {
    return { error: 'Enter the operator password.' };
  }

  let env: OperatorEnv;
  try {
    env = loadOperatorEnv();
  } catch {
    return { error: 'Operator access is not configured on this deployment.' };
  }

  const requestHeaders = await headers();
  const throttleKey = clientRateLimitKey((name) => requestHeaders.get(name));
  const decision = loginRateLimiter.check(throttleKey);
  if (!decision.allowed) {
    return {
      error: `Too many attempts. Try again in ${Math.ceil(decision.retryAfterSeconds / 60)} minute(s).`,
    };
  }

  if (!verifyOperatorPassword(password, env.DASHBOARD_PASSWORD)) {
    loginRateLimiter.recordFailure(throttleKey);
    return { error: 'That password is not correct.' };
  }

  loginRateLimiter.clear(throttleKey);

  const cookieStore = await cookies();
  const token = signSessionToken({ secret: env.SESSION_SECRET });
  cookieStore.set(SESSION_COOKIE_NAME, token, sessionCookieOptions(env.NODE_ENV === 'production'));

  redirect(safeNextPath(formData.get('next')));
}

/** Clears the operator session cookie and returns to the login page. */
export async function logoutAction(): Promise<void> {
  const cookieStore = await cookies();
  const secure = process.env.NODE_ENV === 'production';
  cookieStore.set(SESSION_COOKIE_NAME, '', sessionCookieOptions(secure, 0));
  redirect('/login');
}
