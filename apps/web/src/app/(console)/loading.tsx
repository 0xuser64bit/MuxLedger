import styles from './pages.module.css';

export default function ConsoleLoading() {
  return (
    <div className={styles.loadingWrap} aria-busy="true" aria-label="Loading console view">
      <div className={styles.loadingHeader}>
        <div
          className={styles.skeleton ?? ''}
          style={{ height: '2.4rem', width: 'min(18rem, 60%)' }}
        />
        <div
          className={styles.skeleton ?? ''}
          style={{ height: '0.9rem', width: 'min(34rem, 85%)' }}
        />
      </div>
      <div className={styles.loadingHero}>
        <div className={`${styles.skeleton ?? ''} ${styles.loadingBlock ?? ''}`} />
        <div className={`${styles.skeleton ?? ''} ${styles.loadingBlock ?? ''}`} />
      </div>
      <div className={styles.metricStrip}>
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className={styles.skeleton ?? ''} style={{ height: '5.2rem' }} />
        ))}
      </div>
      <div className={`${styles.skeleton ?? ''} ${styles.loadingBlockTall ?? ''}`} />
      <span className="srOnly">Loading console data…</span>
    </div>
  );
}
