import { Link } from '../../components/app-link';

import { ui } from '../../components/ui';

export default function ConsoleNotFound() {
  return (
    <div
      style={{
        display: 'grid',
        justifyItems: 'center',
        gap: '0.65rem',
        padding: '4rem 1rem',
        textAlign: 'center',
      }}
    >
      <p
        style={{
          color: 'var(--accent-strong)',
          fontFamily: 'var(--font-mono)',
          fontSize: '0.78rem',
        }}
      >
        404
      </p>
      <h1 style={{ fontSize: 'clamp(2rem, 4vw, 2.8rem)' }}>That record could not be found</h1>
      <p style={{ maxWidth: '32rem', color: 'var(--text-soft)', fontSize: '0.9rem' }}>
        The invoice, customer, or destination may not exist on this deployment. Check the link or
        return to the overview.
      </p>
      <div style={{ marginTop: '0.8rem' }}>
        <Link href="/" className={`${ui.btn} ${ui.btnPrimary ?? ''}`}>
          Back to overview
        </Link>
      </div>
    </div>
  );
}
