import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { loadOperatorEnv, type OperatorEnv } from '../../config/env';
import { SESSION_COOKIE_NAME, safeNextPath, verifySessionToken } from './session';

/**
 * Guards console layouts, pages, and server actions. Invalid configuration or
 * missing/expired sessions redirect to the login page without revealing which
 * check failed.
 */
function loginPath(nextPath?: string): string {
  if (nextPath === undefined) {
    return '/login';
  }
  const safe = safeNextPath(nextPath);
  return safe === '/' ? '/login' : `/login?next=${encodeURIComponent(safe)}`;
}

export async function requireOperatorEnv(nextPath?: string): Promise<OperatorEnv> {
  let env: OperatorEnv;
  try {
    env = loadOperatorEnv();
  } catch {
    redirect(loginPath(nextPath));
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!verifySessionToken(token, { secret: env.SESSION_SECRET })) {
    redirect(loginPath(nextPath));
  }
  return env;
}
