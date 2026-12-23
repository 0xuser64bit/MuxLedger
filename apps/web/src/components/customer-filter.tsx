import type { Customer } from '../lib/api-client';
import { Link } from './app-link';
import ui from './ui.module.css';

/** Says that a list shows only one customer, and leads back to the whole list. */
export function CustomerFilter({
  customer,
  allHref,
}: {
  readonly customer: Customer | null;
  readonly allHref: string;
}) {
  return customer === null ? null : (
    <p className={ui.customerFilter}>
      <span>
        Only{' '}
        <Link href={`/customers/${customer.id}`} className={ui.rowLink}>
          {customer.name}
        </Link>
      </span>
      <Link href={allHref} className={`${ui.btn} ${ui.btnSecondary} ${ui.btnSmall}`}>
        Show all customers
      </Link>
    </p>
  );
}
