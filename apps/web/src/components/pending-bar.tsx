import styles from './pending-bar.module.css';

export function PendingBar() {
  return (
    <span className={styles.bar} role="status">
      <span className="srOnly"> Loading…</span>
    </span>
  );
}
