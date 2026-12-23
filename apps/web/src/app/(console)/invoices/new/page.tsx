import { redirect } from 'next/navigation';

import { Link } from '../../../../components/app-link';

import { InvoiceForm } from '../../../../components/forms/invoice-form';
import { ChevronLeftIcon, PlusIcon } from '../../../../components/icons';
import { RefreshButton } from '../../../../components/refresh-button';
import { EmptyState, ErrorPanel, PageHeader, Panel, ui } from '../../../../components/ui';
import { loadConsoleContext, safePageError } from '../../../../lib/server/console';
import formStyles from '../../../../components/forms.module.css';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'New invoice' };

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function NewInvoicePage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { api, asset, readOnly } = await loadConsoleContext();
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
      <>
        <Link href="/invoices" className={ui.backLink}>
          <ChevronLeftIcon size={14} />
          Invoices
        </Link>
        <PageHeader title="New invoice" />
        <ErrorPanel message={safePageError(caught)} action={<RefreshButton />} />
      </>
    );
  }

  if (customers.length === 0) {
    return (
      <>
        <Link href="/invoices" className={ui.backLink}>
          <ChevronLeftIcon size={14} />
          Invoices
        </Link>
        <PageHeader title="New invoice" description="Every invoice belongs to a customer." />
        <Panel>
          <EmptyState
            title="Add a customer first"
            description="Then come back to set the amount."
            action={
              <Link href="/customers/new" className={`${ui.btn} ${ui.btnPrimary ?? ''}`}>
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
      <Link href="/invoices" className={ui.backLink}>
        <ChevronLeftIcon size={14} />
        Invoices
      </Link>
      <PageHeader
        title="New invoice"
        description="It is marked paid when the money arrives, never by hand."
      />

      <div className={formStyles.layout}>
        <Panel as="section" className={formStyles.formPanel}>
          <InvoiceForm
            customers={sortedCustomers}
            asset={asset}
            {...(initialCustomerId !== undefined ? { initialCustomerId } : {})}
          />
        </Panel>
      </div>
    </>
  );
}
