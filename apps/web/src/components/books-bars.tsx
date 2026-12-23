import type { AssetDisplayConfig } from '../config/env';
import { formatAmount, groupDecimalString } from '../lib/amount';
import type { Books } from '../lib/api-client';
import { summarizeBooks } from '../lib/books';
import styles from './books-bars.module.css';

/**
 * The product's one claim, drawn: an ink bar for what the ledger recorded and a
 * yellow bar for where the chain says the money is. Equal bars mean no payment
 * was missed or counted twice.
 */
export function BooksBars({
  books,
  asset,
}: {
  readonly books: Books;
  readonly asset: AssetDisplayConfig | null;
}) {
  const { parts, receivedMinor } = summarizeBooks(books);
  return (
    <div className={styles.bars}>
      <div className={styles.row}>
        <p className={styles.label}>
          Received, by our count
          <strong className="tnum">{formatAmount(receivedMinor, asset)}</strong>
        </p>
        <div className={`${styles.bar} ${styles.ledger}`} />
      </div>
      <div className={styles.row}>
        <div className={styles.bar}>
          {parts.map(({ label, percent, amountMinor }) =>
            // By amount, not percent: a tiny share still shows as a sliver.
            amountMinor !== null && amountMinor !== '0' ? (
              <div key={label} className={styles.part} style={{ width: `${percent}%` }} />
            ) : null,
          )}
        </div>
        <dl className={styles.legend}>
          {parts.map(({ label, amountMinor }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className="tnum">
                {amountMinor === null ? 'Not read yet' : formatAmount(amountMinor, asset)}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

export function BooksVerdict({ books }: { readonly books: Books }) {
  const { headline, tone } = summarizeBooks(books);
  return (
    <p className={`${styles.verdict} ${tone === 'danger' ? styles.verdictDanger : ''}`}>
      <strong>{headline}</strong>
      {books.verifiedThroughLedger === null ? null : (
        <span className="tnum">
          Checked through ledger {groupDecimalString(String(books.verifiedThroughLedger))}
        </span>
      )}
    </p>
  );
}
