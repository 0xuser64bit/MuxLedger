import { redirect } from 'next/navigation';

import { Link } from '../../../../components/app-link';

import { DestinationForm } from '../../../../components/forms/destination-form';
import { ChevronLeftIcon, PlusIcon } from '../../../../components/icons';
import { RefreshButton } from '../../../../components/refresh-button';
import { EmptyState, ErrorPanel, PageHeader, Panel, ui } from '../../../../components/ui';
import { loadConsoleContext, safePageError } from '../../../../lib/server/console';
import formStyles from '../../../../components/forms.module.css';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Issue an address' };

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function NewDestinationPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { api, readOnly } = await loadConsoleContext();
  if (readOnly) {
    redirect('/destinations');
  }
  const params = await searchParams;
  const initialInvoiceId = firstParam(params.invoiceId);
  const initialCustomerId = firstParam(params.customerId);

  let customers;
  let invoices;
  try {
    [customers, invoices] = await Promise.all([api.getCustomers(), api.getInvoices()]);
  } catch (caught) {
    return (
      <>
        <Link href="/destinations" className={ui.backLink}>
          <ChevronLeftIcon size={14} />
          Addresses
        </Link>
        <PageHeader title="Issue an address" />
        <ErrorPanel message={safePageError(caught)} action={<RefreshButton />} />
      </>
    );
  }

  if (customers.length === 0 && invoices.length === 0) {
    return (
      <>
        <Link href="/destinations" className={ui.backLink}>
          <ChevronLeftIcon size={14} />
          Addresses
        </Link>
        <PageHeader
          title="Issue an address"
          description="An address belongs to an invoice or a customer, so create one of those first."
        />
        <Panel>
          <EmptyState
            title="Add a customer or invoice first"
            description="Then come back to issue an address for it."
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

  const customerNames = new Map(customers.map((customer) => [customer.id, customer.name]));
  const customerOptions = [...customers]
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((customer) => ({ id: customer.id, name: customer.name }));
  const invoiceOptions = [...invoices]
    .sort((left, right) => left.reference.localeCompare(right.reference))
    .map((invoice) => ({
      id: invoice.id,
      reference: invoice.reference,
      customerName: customerNames.get(invoice.customerId) ?? 'Unknown customer',
    }));

  return (
    <>
      <Link href="/destinations" className={ui.backLink}>
        <ChevronLeftIcon size={14} />
        Addresses
      </Link>
      <PageHeader
        title="Issue an address"
        description="It costs nothing, creates nothing on-chain, and always belongs to the same invoice or customer."
      />

      <div className={formStyles.layout}>
        <Panel as="section" className={formStyles.formPanel}>
          <DestinationForm
            customers={customerOptions}
            invoices={invoiceOptions}
            {...(initialInvoiceId !== undefined ? { initialInvoiceId } : {})}
            {...(initialCustomerId !== undefined ? { initialCustomerId } : {})}
          />
        </Panel>
      </div>
    </>
  );
}
