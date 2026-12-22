import { redirect } from 'next/navigation';

import { Link } from '../../../../components/app-link';

import { InvoiceForm } from '../../../../components/forms/invoice-form';
import { ChevronLeftIcon, PlusIcon, ShieldIcon } from '../../../../components/icons';
import { RefreshButton } from '../../../../components/refresh-button';
import { EmptyState, ErrorPanel, PageHeader, Panel, ui } from '../../../../components/ui';
import { loadConsoleContext, safePageError } from '../../../../lib/server/console';
import formStyles from '../../../../components/forms.module.css';

export const dynamic = 'force-dynamic';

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
        <PageHeader
          title="New invoice"
          description="Every invoice belongs to a customer. Add one first, then set the exact expected amount."
        />
        <Panel>
          <EmptyState
            title="Add a customer first"
            description="Invoices are attributed to a customer. Create a customer, then return here to define the expected amount."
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
        description="Set an exact expected amount. Invoice status will be derived from verified payments — nothing is marked paid manually."
      />

      <div className={formStyles.layout}>
        <Panel as="section" className={formStyles.formPanel}>
          <InvoiceForm
            customers={sortedCustomers}
            asset={asset}
            {...(initialCustomerId !== undefined ? { initialCustomerId } : {})}
          />
        </Panel>

        <aside className={formStyles.sideStack} aria-label="Guidance and context">
          <div className={formStyles.infoCard}>
            <h2 className={formStyles.infoTitle}>Exact amounts</h2>
            <ul className={formStyles.infoList}>
              <li>
                <ShieldIcon size={15} />
                <span>
                  Amounts are stored as positive i128 values in the asset&apos;s integer base units.
                  No floating point is used, ever.
                </span>
              </li>
              <li>
                <ShieldIcon size={15} />
                <span>
                  {asset
                    ? `Entered ${asset.code} amounts are converted exactly using ${asset.decimals} decimal place${asset.decimals === 1 ? '' : 's'}.`
                    : 'Enter whole base units directly (for example 10000000).'}
                </span>
              </li>
            </ul>
          </div>
          <div className={formStyles.infoCard}>
            <h2 className={formStyles.infoTitle}>Derived status</h2>
            <ul className={formStyles.infoList}>
              <li>
                <span>
                  <strong>Unpaid</strong> — no verified value attributed.
                </span>
              </li>
              <li>
                <span>
                  <strong>Partial</strong> — some, but not all, received.
                </span>
              </li>
              <li>
                <span>
                  <strong>Paid</strong> — expected amount received exactly.
                </span>
              </li>
              <li>
                <span>
                  <strong>Overpaid</strong> — received more than expected.
                </span>
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </>
  );
}
