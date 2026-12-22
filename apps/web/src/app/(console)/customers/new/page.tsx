import { redirect } from 'next/navigation';

import { Link } from '../../../../components/app-link';

import { CustomerForm } from '../../../../components/forms/customer-form';
import { ArrowRightIcon, ChevronLeftIcon } from '../../../../components/icons';
import { PageHeader, Panel, ui } from '../../../../components/ui';
import { loadConsoleContext } from '../../../../lib/server/console';
import formStyles from '../../../../components/forms.module.css';

export const dynamic = 'force-dynamic';

export default async function NewCustomerPage() {
  const { readOnly } = await loadConsoleContext();
  if (readOnly) {
    redirect('/customers');
  }

  return (
    <>
      <Link href="/customers" className={ui.backLink}>
        <ChevronLeftIcon size={14} />
        Customers
      </Link>
      <PageHeader
        title="New customer"
        description="Create the attribution owner first. Invoices and destinations are linked to a customer."
      />

      <div className={formStyles.layout}>
        <Panel as="section" className={formStyles.formPanel}>
          <CustomerForm />
        </Panel>

        <aside className={formStyles.sideStack} aria-label="Guidance and context">
          <div className={formStyles.infoCard}>
            <h2 className={formStyles.infoTitle}>What happens next</h2>
            <ul className={formStyles.infoList}>
              <li>
                <ArrowRightIcon size={15} />
                <span>Create an invoice for this customer with an exact expected amount.</span>
              </li>
              <li>
                <ArrowRightIcon size={15} />
                <span>Issue a CAP-84 destination for the invoice or for the customer account.</span>
              </li>
              <li>
                <ArrowRightIcon size={15} />
                <span>
                  Payments to that destination are verified from Stellar RPC and attributed here.
                </span>
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </>
  );
}
