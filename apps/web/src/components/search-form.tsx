'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useTransition, type FormEvent } from 'react';

import { buildQueryString } from '../lib/console';
import { Link } from './app-link';
import { SearchIcon } from './icons';
import { PendingBar } from './pending-bar';
import styles from './search-form.module.css';
import ui from './ui.module.css';

/** Filters a list through its URL, so a search can be shared and works without scripts. */
export function SearchForm({
  action,
  label,
  placeholder,
  query,
  filters = {},
}: {
  readonly action: string;
  readonly label: string;
  readonly placeholder: string;
  readonly query: string;
  /** Other active filters to keep while searching. */
  readonly filters?: Readonly<Record<string, string | undefined>>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const active = Object.entries(filters).filter(([, value]) => value !== undefined);

  // Going back, or clearing the search, changes the query without typing. The
  // input itself stays, so it keeps the keyboard focus.
  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.value = query;
    }
  }, [query]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = inputRef.current?.value.trim();
    startTransition(() => router.push(`${action}${buildQueryString({ ...filters, q })}`));
  }

  return (
    <form method="get" action={action} className={styles.form} role="search" onSubmit={search}>
      {active.map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <div className={styles.wrap}>
        <SearchIcon size={16} className={styles.icon} />
        <input
          ref={inputRef}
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
      {active.length > 0 || query.length > 0 ? (
        <Link href={action} className={`${ui.btn} ${ui.btnGhost}`}>
          Clear
        </Link>
      ) : null}
      {pending ? <PendingBar /> : null}
    </form>
  );
}
