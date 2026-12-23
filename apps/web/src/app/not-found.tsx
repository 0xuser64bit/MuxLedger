import { Link } from '../components/app-link';

export default function RootNotFound() {
  return (
    <main
      style={{
        display: 'grid',
        placeItems: 'center',
        minHeight: '100vh',
        padding: '2rem',
        background: 'var(--canvas)',
      }}
    >
      <div style={{ display: 'grid', gap: '0.7rem', maxWidth: '28rem', textAlign: 'center' }}>
        <p
          style={{
            color: 'var(--ink)',
            fontFamily: 'var(--font-mono)',
            fontSize: '0.78rem',
          }}
        >
          404
        </p>
        <h1 style={{ fontSize: 'clamp(2rem, 5vw, 2.7rem)' }}>Page not found</h1>
        <p style={{ color: 'var(--text-soft)', fontSize: '0.9rem' }}>
          Check the link. A checkout link stops working only if it was mistyped.
        </p>
        <p style={{ marginTop: '0.6rem' }}>
          <Link
            href="/"
            style={{
              color: 'var(--ink)',
              fontSize: '0.86rem',
              fontWeight: 600,
              textDecoration: 'underline',
              textUnderlineOffset: '3px',
            }}
          >
            Go to the start page
          </Link>
        </p>
      </div>
    </main>
  );
}
