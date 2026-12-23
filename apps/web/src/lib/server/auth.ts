import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { loadOperatorEnv, type OperatorEnv } from '../../config/env';
import { CONSOLE_HOME, SESSION_COOKIE_NAME, safeNextPath, verifySessionToken } from './session';

export interface OperatorSession {
  readonly env: OperatorEnv;
  readonly readOnly: boolean;
}

export const READ_ONLY_DEMO_MESSAGE = 'Read-only demo: sign in as operator to make changes.';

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
  return safe === CONSOLE_HOME ? '/login' : `/login?next=${encodeURIComponent(safe)}`;
}

export async function requireOperatorSession(nextPath?: string): Promise<OperatorSession> {
  let env: OperatorEnv;
  try {
    env = loadOperatorEnv();
  } catch {
    redirect(loginPath(nextPath));
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const payload = verifySessionToken(token, { secret: env.SESSION_SECRET });
  if (!payload) {
    redirect(loginPath(nextPath));
  }
  return { env, readOnly: payload.readOnly === true };
}

export type OperatorActionAuth =
  | { readonly allowed: true; readonly env: OperatorEnv }
  | { readonly allowed: false; readonly readOnly: true };

/** Guards server actions: demo sessions receive a safe error, never a mutation. */
export async function requireOperatorAction(nextPath?: string): Promise<OperatorActionAuth> {
  const { env, readOnly } = await requireOperatorSession(nextPath);
  if (readOnly) {
    return { allowed: false, readOnly: true };
  }
  return { allowed: true, env };
}
