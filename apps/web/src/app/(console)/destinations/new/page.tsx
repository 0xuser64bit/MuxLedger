import { redirect } from 'next/navigation';

import { Link } from '../../../../components/app-link';
import { DestinationForm } from '../../../../components/forms/destination-form';
import { PlusIcon } from '../../../../components/icons';
import { LoadError } from '../../../../components/load-error';
import { BackLink, EmptyState, PageHeader, Panel } from '../../../../components/ui';
import ui from '../../../../components/ui.module.css';
import { firstParam, type SearchParams } from '../../../../lib/console';
import { loadConsoleContext } from '../../../../lib/server/console';
import formStyles from '../../../../components/forms.module.css';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Issue an address' };

export default async function NewDestinationPage({
  searchParams,
}: {
  readonly searchParams: SearchParams;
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
      <LoadError
        title="Issue an address"
        error={caught}
        back={{ href: '/destinations', label: 'Addresses' }}
      />
    );
  }

  if (customers.length === 0 && invoices.length === 0) {
    return (
      <>
        <BackLink href="/destinations">Addresses</BackLink>
        <PageHeader
          title="Issue an address"
          description="An address belongs to an invoice or a customer, so create one of those first."
        />
        <Panel>
          <EmptyState
            title="Add a customer or invoice first"
            description="Then come back to issue an address for it."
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
      <BackLink href="/destinations">Addresses</BackLink>
      <PageHeader
        title="Issue an address"
        description="It costs nothing, creates nothing on-chain, and always belongs to the same invoice or customer."
      />

      <div className={formStyles.layout}>
        <Panel className={formStyles.formPanel}>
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
