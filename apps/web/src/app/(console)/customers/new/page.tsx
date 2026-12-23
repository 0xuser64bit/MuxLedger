import { redirect } from 'next/navigation';

import { Link } from '../../../../components/app-link';

import { CustomerForm } from '../../../../components/forms/customer-form';
import { ChevronLeftIcon } from '../../../../components/icons';
import { PageHeader, Panel, ui } from '../../../../components/ui';
import { loadConsoleContext } from '../../../../lib/server/console';
import formStyles from '../../../../components/forms.module.css';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'New customer' };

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
      <PageHeader title="New customer" description="Invoices and addresses belong to a customer." />

      <div className={formStyles.layout}>
        <Panel as="section" className={formStyles.formPanel}>
          <CustomerForm />
        </Panel>
      </div>
    </>
  );
}
