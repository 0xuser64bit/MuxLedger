import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { BrandGlyph, ShieldIcon } from '../../components/icons';
import { loadOperatorEnv, type OperatorEnv } from '../../config/env';
import { SESSION_COOKIE_NAME, safeNextPath, verifySessionToken } from '../../lib/server/session';
import { LoginForm } from './login-form';
import styles from './login.module.css';

export const dynamic = 'force-dynamic';

const FEATURES = [
  {
    index: '01',
    title: 'CAP-84 muxed destinations',
    copy: 'One pooled contract, an unguessable W… address for every customer or invoice. No accounts or contracts deployed per payer.',
  },
  {
    index: '02',
    title: 'Verified RPC ingestion',
    copy: 'SAC transfer events are decoded strictly, confirmed against successful transactions, and deduplicated by event ID.',
  },
  {
    index: '03',
    title: 'Exact reconciliation',
    copy: 'Every amount stays an integer in base units. Invoice status is derived from verified payments, never from floating point.',
  },
] as const;

export default async function LoginPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const nextPath = safeNextPath(rawNext);

  let env: OperatorEnv | null;
  try {
    env = loadOperatorEnv();
  } catch {
    env = null;
  }

  if (env !== null) {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const session = verifySessionToken(token, { secret: env.SESSION_SECRET });
    // A read-only demo session should still be able to reach the operator form.
    if (session && session.readOnly !== true) {
      redirect(nextPath);
    }
  }
  const configured = env !== null;
  const demoEnabled = env?.DEMO_READ_ONLY_ENABLED === true;

  return (
    <main className={styles.page}>
      <section className={styles.story} aria-labelledby="login-story-title">
        <span className={styles.brand}>
          <span className={styles.brandMark}>
            <BrandGlyph size={25} />
          </span>
          <span className={styles.brandName}>MuxLedger</span>
        </span>

        <div className={styles.storyBody}>
          <h1 id="login-story-title" className={styles.storyTitle}>
            Virtual accounts for Stellar, reconciled to the base unit.
          </h1>
          <p className={styles.storyLede}>
            Issue muxed contract destinations, watch verified SAC payments arrive from Stellar RPC,
            and reconcile every invoice with exact integer accounting.
          </p>

          <ul className={styles.featureList}>
            {FEATURES.map((feature) => (
              <li key={feature.index} className={styles.featureItem}>
                <span className={styles.featureIndex} aria-hidden="true">
                  {feature.index}
                </span>
                <div>
                  <p className={styles.featureTitle}>{feature.title}</p>
                  <p className={styles.featureCopy}>{feature.copy}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className={styles.traceCard} aria-hidden="true">
          <div className={styles.traceHeader}>
            <span className={styles.tracePulse} />
            <span>SAC transfer event</span>
            <span className={styles.traceStatus}>verified</span>
          </div>
          <p className={styles.traceAddress}>
            WANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY77…
          </p>
          <div className={styles.traceGrid}>
            <div>
              <p className={styles.traceLabel}>to</p>
              <p className={styles.traceValue}>CANKX…77BAW</p>
            </div>
            <div>
              <p className={styles.traceLabel}>to_muxed_id</p>
              <p className={styles.traceValue}>uint64</p>
            </div>
            <div>
              <p className={styles.traceLabel}>amount</p>
              <p className={styles.traceValue}>i128 &gt; 0</p>
            </div>
          </div>
          <p className={styles.traceFootnote}>
            Base contract in the event topic, multiplexing ID in the data map, checked against the
            confirmed transaction before attribution.
          </p>
        </div>
      </section>

      <section className={styles.formSide} aria-label="Operator access">
        <div className={styles.formCard}>
          {configured && demoEnabled ? (
            <div className={styles.demoCard}>
              <p className={styles.demoTitle}>Just looking?</p>
              <p className={styles.demoCopy}>
                Explore the seeded testnet workspace with a read-only session. No changes are saved.
              </p>
              {/* Full-page navigation: /demo is a route handler that sets the session cookie. */}
              <a href="/demo" className={styles.demoLink}>
                Open read-only demo <span aria-hidden="true">→</span>
              </a>
            </div>
          ) : null}
          {configured ? (
            <LoginForm nextPath={nextPath} />
          ) : (
            <>
              <h2 className={styles.formHeading}>Operator access needs configuration</h2>
              <p className={styles.formIntro}>
                The web server is missing or rejecting its private operator configuration. Set
                strong server-side values and reload this page.
              </p>
              <div className={styles.configCard} role="alert">
                <strong>Required environment variables</strong>
                <ul>
                  <li>
                    <code>API_ACCESS_TOKEN</code> — bearer token for the MuxLedger API
                  </li>
                  <li>
                    <code>DASHBOARD_PASSWORD</code> — operator sign-in password
                  </li>
                  <li>
                    <code>SESSION_SECRET</code> — signing key for session cookies
                  </li>
                </ul>
                <p>
                  Production rejects the example placeholder secrets from the example files; set
                  unique server-only values.
                </p>
              </div>
            </>
          )}

          <p className={styles.sideFoot}>
            <ShieldIcon size={14} /> Single-tenant console · Stellar testnet · no custody or signing
          </p>
        </div>
      </section>
    </main>
  );
}
