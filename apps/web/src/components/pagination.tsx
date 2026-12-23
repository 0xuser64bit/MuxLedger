import { buildPageHref, paginationItems, totalPagesFor } from '../lib/console';
import { Link } from './app-link';
import ui from './ui.module.css';

export function Pagination({
  page,
  total,
  limit,
  basePath,
  query = {},
}: {
  readonly page: number;
  readonly total: number;
  readonly limit: number;
  readonly basePath: string;
  readonly query?: Readonly<Record<string, string | undefined>>;
}) {
  const totalPages = totalPagesFor(total, limit);
  if (totalPages <= 1) {
    return null;
  }

  const items = paginationItems(page, totalPages);
  const previousHref = buildPageHref(basePath, query, Math.max(1, page - 1));
  const nextHref = buildPageHref(basePath, query, Math.min(totalPages, page + 1));

  return (
    <nav className={ui.pagination} aria-label="Pagination">
      {page > 1 ? (
        <Link
          href={previousHref}
          className={`${ui.btn} ${ui.btnSecondary ?? ''} ${ui.btnSmall ?? ''}`}
          rel="prev"
        >
          Previous
        </Link>
      ) : (
        <span
          className={`${ui.btn} ${ui.btnSecondary ?? ''} ${ui.btnSmall ?? ''} ${ui.btnDisabled ?? ''}`}
          aria-disabled="true"
        >
          Previous
        </span>
      )}

      <ol className={ui.pageList}>
        {items.map((item, index) =>
          item === 'ellipsis' ? (
            <li key={`ellipsis-${index}`} className={ui.pageEllipsis} aria-hidden="true">
              …
            </li>
          ) : (
            <li key={item}>
              <Link
                href={buildPageHref(basePath, query, item)}
                className={`${ui.pageLink} ${item === page ? (ui.pageLinkActive ?? '') : ''}`}
                aria-current={item === page ? 'page' : undefined}
                aria-label={`Page ${item}`}
              >
                {item}
              </Link>
            </li>
          ),
        )}
      </ol>

      {page < totalPages ? (
        <Link
          href={nextHref}
          className={`${ui.btn} ${ui.btnSecondary ?? ''} ${ui.btnSmall ?? ''}`}
          rel="next"
        >
          Next
        </Link>
      ) : (
        <span
          className={`${ui.btn} ${ui.btnSecondary ?? ''} ${ui.btnSmall ?? ''} ${ui.btnDisabled ?? ''}`}
          aria-disabled="true"
        >
          Next
        </span>
      )}
    </nav>
  );
}
