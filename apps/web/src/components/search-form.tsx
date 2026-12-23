import { Link } from './app-link';
import { SearchIcon } from './icons';
import styles from './search-form.module.css';
import ui from './ui.module.css';

/** Filters a list through its URL, so a search can be shared and works without scripts. */
export function SearchForm({
  action,
  label,
  placeholder,
  query,
  filter,
}: {
  readonly action: string;
  readonly label: string;
  readonly placeholder: string;
  readonly query: string;
  /** Another active filter to keep while searching. */
  readonly filter?: { readonly name: string; readonly value: string } | undefined;
}) {
  return (
    <form method="get" action={action} className={styles.form} role="search">
      {filter ? <input type="hidden" name={filter.name} value={filter.value} /> : null}
      <div className={styles.wrap}>
        <SearchIcon size={16} className={styles.icon} />
        <input
          key={query}
          type="search"
          name="q"
          defaultValue={query}
          className={styles.input}
          placeholder={placeholder}
          aria-label={label}
          maxLength={100}
        />
      </div>
      <button type="submit" className={`${ui.btn} ${ui.btnSecondary}`}>
        Search
      </button>
      {filter || query.length > 0 ? (
        <Link href={action} className={`${ui.btn} ${ui.btnGhost}`}>
          Clear
        </Link>
      ) : null}
    </form>
  );
}
