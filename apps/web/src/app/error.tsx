'use client';

import { useEffect } from 'react';

export default function AppError({
  error,
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}) {
  useEffect(() => {
    // The server logs the underlying failure; never render raw error details.
    console.error('MuxLedger console render error', error.digest ?? 'no-digest');
  }, [error]);

  return (
    <main
      style={{
        display: 'grid',
        placeItems: 'center',
        minHeight: '100vh',
        padding: '2rem',
        background: 'var(--paper-100)',
      }}
    >
      <div style={{ display: 'grid', gap: '0.7rem', maxWidth: '30rem', textAlign: 'center' }}>
        <p style={{ color: 'var(--rose)', fontFamily: 'var(--font-mono)', fontSize: '0.78rem' }}>
          Something went wrong
        </p>
        <h1 style={{ fontSize: 'clamp(1.9rem, 4vw, 2.5rem)' }}>This view could not be rendered</h1>
        <p style={{ color: 'var(--text-soft)', fontSize: '0.9rem', lineHeight: 1.6 }}>
          The console hit an unexpected error. Your data is unchanged; try the request again.
        </p>
        <div style={{ marginTop: '0.7rem' }}>
          <button
            type="button"
            onClick={() => reset()}
            style={{
              padding: '0.55rem 1rem',
              border: '1px solid var(--ink-900)',
              borderRadius: '8px',
              background: 'var(--ink-900)',
              color: '#fff',
              fontSize: '0.86rem',
              fontWeight: 600,
            }}
          >
            Try again
          </button>
        </div>
      </div>
    </main>
  );
}
