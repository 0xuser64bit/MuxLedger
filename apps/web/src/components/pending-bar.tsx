import styles from './pending-bar.module.css';

/** A bar at the top of the window, for a page that has not arrived yet. */
export function PendingBar() {
  return (
    <span className={styles.bar} role="status">
      <span className="srOnly"> Loading…</span>
    </span>
  );
}
