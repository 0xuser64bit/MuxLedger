import { buildQueryString } from '../lib/console';
import { DownloadIcon } from './icons';
import ui from './ui.module.css';

/** Downloads what the list shows, with its filters and without its pages. */
export function ExportLink({
  list,
  query,
}: {
  readonly list: 'invoices' | 'payments';
  readonly query: Readonly<Record<string, string | undefined>>;
}) {
  return (
    <a
      href={`/${list}/export${buildQueryString(query)}`}
      className={`${ui.btn} ${ui.btnSecondary}`}
    >
      <DownloadIcon size={15} />
      Export CSV
    </a>
  );
}
