import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { Link } from '../../components/app-link';
import { BrandGlyph } from '../../components/icons';
import ui from '../../components/ui.module.css';
import { loadOperatorEnv, type OperatorEnv } from '../../config/env';
import { SESSION_COOKIE_NAME, safeNextPath, verifySessionToken } from '../../lib/server/session';
import { LoginForm } from './login-form';
import styles from './login.module.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const nextPath = safeNextPath(Array.isArray(params.next) ? params.next[0] : params.next);

  let env: OperatorEnv | null;
  try {
    env = loadOperatorEnv();
  } catch {
    env = null;
  }

  if (env !== null) {
    const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    const session = verifySessionToken(token, { secret: env.SESSION_SECRET });
    // Demo visitors may still sign in as the operator.
    if (session && session.readOnly !== true) {
      redirect(nextPath);
    }
  }

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <Link href="/" className={styles.brand}>
          <BrandGlyph size={28} />
          MuxLedger
        </Link>
        {env === null ? (
          <div role="alert" className={styles.unconfigured}>
            <h1 className={styles.heading}>The console is not set up</h1>
            <p>
              The web server needs these variables, and rejects the example values in production:
            </p>
            <ul>
              <li>
                <code>API_ACCESS_TOKEN</code>, the token the API expects
              </li>
              <li>
                <code>DASHBOARD_PASSWORD</code>, what you sign in with
              </li>
              <li>
                <code>SESSION_SECRET</code>, which signs session cookies
              </li>
            </ul>
          </div>
        ) : (
          <LoginForm nextPath={nextPath} />
        )}
        {env?.DEMO_READ_ONLY_ENABLED ? (
          <p className={styles.demo}>
            Just looking? {/* A full page load: /demo is a route handler that sets a cookie. */}
            <a href={`/demo?next=${encodeURIComponent(nextPath)}`} className={ui.rowLink}>
              Open the read-only demo
            </a>
          </p>
        ) : null}
      </div>
    </main>
  );
}
