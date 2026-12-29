import styles from './ui.module.css';

/** One line for each asset, because amounts in different assets have no sum. */
export function AmountLines({ amounts }: { readonly amounts: readonly string[] }) {
  return (
    <span className={styles.amountLines}>
      {amounts.map((amount) => (
        <span key={amount}>{amount}</span>
      ))}
    </span>
  );
}
