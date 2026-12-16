import { loadWebEnv } from '../config/env';
import { checkApiHealth } from '../lib/api-health';

export const dynamic = 'force-dynamic';

type UnreachableReason = 'timeout' | 'network' | 'invalid_response' | 'configuration';

type DisplayStatus =
  | { state: 'reachable'; apiBaseUrl: string }
  | { state: 'unreachable'; reason: UnreachableReason; apiBaseUrl: string | null };

const unreachableCopy: Readonly<Record<UnreachableReason, string>> = {
  timeout: 'The API did not answer within the health-check timeout.',
  network: 'The API could not be reached from this server.',
  invalid_response: 'The API answered, but not with the expected health response.',
  configuration: 'Server configuration is invalid. Check API_BASE_URL on the web server.',
};

async function loadStatus(): Promise<DisplayStatus> {
  let env;

  try {
    env = loadWebEnv();
  } catch {
    return { state: 'unreachable', reason: 'configuration', apiBaseUrl: null };
  }

  const result = await checkApiHealth({ env });

  if (result.status === 'reachable') {
    return { state: 'reachable', apiBaseUrl: result.apiBaseUrl };
  }

  return {
    state: 'unreachable',
    reason: result.reason,
    apiBaseUrl: result.apiBaseUrl,
  };
}

const inPlaceItems = [
  'Fastify API with validated configuration, structured logs, and centralized errors',
  'SQLite persistence with explicit Drizzle migrations and a separate worker process',
  'Domain primitives for exact uint64 identifiers and SDK-validated CAP-84 addresses',
  'Strict TypeScript, linting, tests, CI, secret scanning, and Claude Code context',
];

const notBuiltItems = [
  'Payment processing and transaction signing',
  'Virtual destination issuance, customers, and invoices',
  'Reconciliation workflows and real-time event ingestion',
  'Authentication, custody, webhooks, and production infrastructure',
];

export default async function HomePage() {
  const status = await loadStatus();
  const reachable = status.state === 'reachable';

  return (
    <main className="page">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            M
          </span>
          <span className="brand-name">MuxLedger</span>
        </div>
        <span className="badge">Engineering foundation</span>
      </header>

      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <p className="eyebrow">Stellar-native reconciliation infrastructure</p>
          <h1 id="hero-title">
            Virtual accounts for Stellar,
            <span className="hero-emphasis"> built on exact accounting.</span>
          </h1>
          <p className="lede">
            MuxLedger will issue CAP-84 muxed contract destinations, attribute incoming payments to
            customers and invoices, and keep an auditable off-chain ledger. This repository
            currently contains the engineering foundation only.
          </p>
          <dl className="facts" aria-label="Initial technical scope">
            <div>
              <dt>Network</dt>
              <dd>Stellar testnet</dd>
            </div>
            <div>
              <dt>Destination</dt>
              <dd>CAP-84 W-address</dd>
            </div>
            <div>
              <dt>Value model</dt>
              <dd>Exact integers, never floats</dd>
            </div>
          </dl>
        </div>

        <aside
          className={`status-card ${reachable ? 'status-card--ok' : 'status-card--down'}`}
          aria-labelledby="api-status-title"
        >
          <div className="status-heading">
            <span className="status-pulse" aria-hidden="true" />
            <span className="status-kicker" id="api-status-title">
              Backend health
            </span>
            <span className="status-value">{reachable ? 'Reachable' : 'Unavailable'}</span>
          </div>
          <p className="status-detail" role="status">
            {reachable
              ? 'The dashboard reached the MuxLedger API liveness endpoint.'
              : unreachableCopy[status.reason]}
          </p>
          <p className="status-meta">
            <span className="status-meta-label">Endpoint</span>
            <code>{status.apiBaseUrl ?? 'API_BASE_URL is not configured'}</code>
          </p>
          <p className="status-footnote">
            Liveness only — this probe does not run migrations or touch chain data.
          </p>
        </aside>
      </section>

      <section className="scope" aria-label="What this foundation includes">
        <article className="scope-card">
          <div className="scope-heading">
            <span className="scope-index">01</span>
            <h2>In place</h2>
          </div>
          <ul>
            {inPlaceItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </article>

        <article className="scope-card scope-card--muted">
          <div className="scope-heading">
            <span className="scope-index">02</span>
            <h2>Deliberately not built</h2>
          </div>
          <ul>
            {notBuiltItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </article>
      </section>

      <footer className="footer">
        <p>Foundation only. Product workflows begin after the engineering baseline is verified.</p>
        <p className="footer-meta">
          CAP-84 · Protocol 30 · exact integer accounting · testnet first
        </p>
      </footer>
    </main>
  );
}
