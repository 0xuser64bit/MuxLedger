import { redirect } from 'next/navigation';

import { Link } from '../../../../components/app-link';
import { InvoiceForm } from '../../../../components/forms/invoice-form';
import { PlusIcon } from '../../../../components/icons';
import { LoadError } from '../../../../components/load-error';
import { BackLink, EmptyState, PageHeader, Panel } from '../../../../components/ui';
import ui from '../../../../components/ui.module.css';
import { firstParam, type SearchParams } from '../../../../lib/console';
import { loadConsoleContext } from '../../../../lib/server/console';
import formStyles from '../../../../components/forms.module.css';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'New invoice' };

export default async function NewInvoicePage({
  searchParams,
}: {
  readonly searchParams: SearchParams;
}) {
  const { api, assets, readOnly } = await loadConsoleContext();
  if (readOnly) {
    redirect('/invoices');
  }
  const params = await searchParams;
  const initialCustomerId = firstParam(params.customerId);

  let customers;
  try {
    customers = await api.getCustomers();
  } catch (caught) {
    return (
      <LoadError
        title="New invoice"
        error={caught}
        back={{ href: '/invoices', label: 'Invoices' }}
      />
    );
  }

  if (customers.length === 0) {
    return (
      <>
        <BackLink href="/invoices">Invoices</BackLink>
        <PageHeader title="New invoice" description="Every invoice belongs to a customer." />
        <Panel>
          <EmptyState
            title="Add a customer first"
            description="Then come back to set the amount."
            action={
              <Link href="/customers/new" className={`${ui.btn} ${ui.btnPrimary}`}>
                <PlusIcon size={16} />
                New customer
              </Link>
            }
          />
        </Panel>
      </>
    );
  }

  const sortedCustomers = [...customers]
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((customer) => ({ id: customer.id, name: customer.name }));

  return (
    <>
      <BackLink href="/invoices">Invoices</BackLink>
      <PageHeader
        title="New invoice"
        description="It gets its own payment address, and is marked paid when the money arrives."
      />

      <div className={formStyles.layout}>
        <Panel className={formStyles.formPanel}>
          <InvoiceForm
            customers={sortedCustomers}
            mainAsset={assets.main}
            moreAssets={assets.more}
            {...(initialCustomerId !== undefined ? { initialCustomerId } : {})}
          />
        </Panel>
      </div>
    </>
  );
}
