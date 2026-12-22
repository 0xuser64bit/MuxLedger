import { redirect } from 'next/navigation';

import { Link } from '../../../../components/app-link';

import { DestinationForm } from '../../../../components/forms/destination-form';
import { ChevronLeftIcon, PlusIcon, ShieldIcon } from '../../../../components/icons';
import { RefreshButton } from '../../../../components/refresh-button';
import { EmptyState, ErrorPanel, PageHeader, Panel, ui } from '../../../../components/ui';
import { loadConsoleContext, safePageError } from '../../../../lib/server/console';
import formStyles from '../../../../components/forms.module.css';

export const dynamic = 'force-dynamic';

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
          Destinations
        </Link>
        <PageHeader title="Issue destination" />
        <ErrorPanel message={safePageError(caught)} action={<RefreshButton />} />
      </>
    );
  }

  if (customers.length === 0 && invoices.length === 0) {
    return (
      <>
        <Link href="/destinations" className={ui.backLink}>
          <ChevronLeftIcon size={14} />
          Destinations
        </Link>
        <PageHeader
          title="Issue destination"
          description="A destination belongs to an invoice or a customer. Create one first, then issue its W… address."
        />
        <Panel>
          <EmptyState
            title="Add a customer or invoice first"
            description="Create a customer, optionally add an invoice, then issue a CAP-84 destination for it."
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
        Destinations
      </Link>
      <PageHeader
        title="Issue destination"
        description="Create an immutable CAP-84 muxed contract address (W…) tied to an invoice or customer account."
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

        <aside className={formStyles.sideStack} aria-label="Guidance and context">
          <div className={formStyles.infoCard}>
            <h2 className={formStyles.infoTitle}>Off-chain issuance</h2>
            <ul className={formStyles.infoList}>
              <li>
                <ShieldIcon size={15} />
                <span>
                  Issuance records an immutable attribution address. It deploys no account or
                  contract, creates no on-chain balance, and costs no fees.
                </span>
              </li>
              <li>
                <ShieldIcon size={15} />
                <span>
                  Muxed IDs come from 8 bytes of CSPRNG randomness, checked against issued
                  destinations and already-ingested payments.
                </span>
              </li>
              <li>
                <ShieldIcon size={15} />
                <span>
                  Addresses are never edited, deleted, or reused. Each W… address has one owner.
                </span>
              </li>
            </ul>
          </div>
          <div className={formStyles.infoCard}>
            <h2 className={formStyles.infoTitle}>Invoice or customer?</h2>
            <ul className={formStyles.infoList}>
              <li>
                <span>
                  Choose <strong>Invoice</strong> when payments should reduce an outstanding balance
                  and update its status.
                </span>
              </li>
              <li>
                <span>
                  Choose <strong>Customer account</strong> for payments that belong to the customer
                  but do not settle a specific invoice.
                </span>
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </>
  );
}
