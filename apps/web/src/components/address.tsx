import styles from './address.module.css';

/** Characters at the end of a `W...` address that differ between invoices. */
const OWN_LENGTH = 17;

/**
 * A `W...` address in two parts: the contract, which every address shares, and
 * the end, which belongs to one invoice. Copying still yields plain text.
 */
export function MuxedAddress({ value }: { readonly value: string }) {
  return (
    <span className={styles.address} title={value}>
      <span className={styles.shared}>{value.slice(0, -OWN_LENGTH)}</span>
      <span className={styles.own}>{value.slice(-OWN_LENGTH)}</span>
    </span>
  );
}
