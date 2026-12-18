import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { loadOperatorEnv, type OperatorEnv } from '../../config/env';
import { SESSION_COOKIE_NAME, verifySessionToken } from './session';

/**
 * Guards console layouts, pages, and server actions. Invalid configuration or
 * missing/expired sessions redirect to the login page without revealing which
 * check failed.
 */
export async function requireOperatorEnv(): Promise<OperatorEnv> {
  let env: OperatorEnv;
  try {
    env = loadOperatorEnv();
  } catch {
    redirect('/login');
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!verifySessionToken(token, { secret: env.SESSION_SECRET })) {
    redirect('/login');
  }
  return env;
}
