import styles from './address.module.css';

/** Characters at the end of a `W...` address that differ between invoices. */
const OWN_LENGTH = 17;

/**
 * A `W...` address in two parts: the contract, which every address shares, and
 * the end, which belongs to one invoice. Copying still yields plain text.
 */
export function MuxedAddress({
  value,
  short = false,
}: {
  readonly value: string;
  readonly short?: boolean;
}) {
  const shared = value.slice(0, -OWN_LENGTH);
  return (
    <span className={`${styles.address} ${short ? styles.short : ''}`} title={value}>
      <span className={styles.shared}>{short ? `${shared.slice(0, 5)}…` : shared}</span>
      <span className={styles.own}>{value.slice(-OWN_LENGTH)}</span>
    </span>
  );
}
