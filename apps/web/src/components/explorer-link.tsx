import type { ReactNode } from 'react';

import { stellarExpertTxUrl } from '../lib/console';
import styles from './explorer-link.module.css';
import { ExternalLinkIcon } from './icons';

/** Leaves the console for Stellar Expert. */
export function ExplorerLink({
  href,
  children,
}: {
  readonly href: string;
  readonly children: ReactNode;
}) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className={styles.link}>
      {children}
      <ExternalLinkIcon size={13} />
      <span className="srOnly"> (opens on Stellar Expert in a new tab)</span>
    </a>
  );
}

export function ExplorerIconLink({
  href,
  label,
}: {
  readonly href: string;
  readonly label: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className={`${styles.link} ${styles.iconOnly}`}
      title={label}
      aria-label={`${label} (opens in a new tab)`}
    >
      <ExternalLinkIcon size={14} />
    </a>
  );
}

/** A transaction, by enough of its hash to recognise it. */
export function TransactionLink({ hash }: { readonly hash: string }) {
  return (
    <ExplorerLink href={stellarExpertTxUrl(hash)}>
      <span className={styles.hash}>
        {hash.slice(0, 8)}…{hash.slice(-6)}
      </span>
    </ExplorerLink>
  );
}
