import type { ReactNode } from 'react';

import styles from './status-page.module.css';

/** Says why there is nothing to show, and offers one way on. */
export function StatusPage({
  label,
  title,
  description,
  action,
  failed = false,
  insideConsole = false,
}: {
  readonly label: string;
  readonly title: string;
  readonly description: string;
  readonly action: ReactNode;
  readonly failed?: boolean;
  /** The console already has a `<main>` and its own height. */
  readonly insideConsole?: boolean;
}) {
  const Tag = insideConsole ? 'div' : 'main';
  return (
    <Tag className={`${styles.page} ${insideConsole ? '' : styles.fullScreen}`}>
      <p className={`${styles.label} ${failed ? styles.failed : ''}`}>{label}</p>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.description}>{description}</p>
      <div className={styles.action}>{action}</div>
    </Tag>
  );
}
