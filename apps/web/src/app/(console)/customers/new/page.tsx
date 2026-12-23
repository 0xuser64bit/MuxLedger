import { redirect } from 'next/navigation';

import { CustomerForm } from '../../../../components/forms/customer-form';
import { BackLink, PageHeader, Panel } from '../../../../components/ui';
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
      <BackLink href="/customers">Customers</BackLink>
      <PageHeader title="New customer" description="Invoices and addresses belong to a customer." />

      <div className={formStyles.layout}>
        <Panel className={formStyles.formPanel}>
          <CustomerForm />
        </Panel>
      </div>
    </>
  );
}
