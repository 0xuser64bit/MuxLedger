'use client';

import { Link } from '../app-link';
import { useActionState, useState } from 'react';

import { createDestinationAction } from '../../app/actions/destinations';
import type { ActionState } from '../../lib/action-state';
import { keepFormValues } from '../../lib/client/keep-form-values';
import {
  shouldShowFormError,
  useEditedFields,
  visibleFieldErrors,
} from '../../lib/client/use-edited-fields';
import { useFocusOnActionError } from '../../lib/client/use-focus-on-action-error';
import { SubmitButton } from '../submit-button';
import { FormError } from '../form-message';
import ui from '../ui.module.css';
import styles from '../forms.module.css';

const INITIAL_STATE: ActionState = { status: 'idle', message: null };

export interface DestinationCustomerOption {
  readonly id: string;
  readonly name: string;
}

export interface DestinationInvoiceOption {
  readonly id: string;
  readonly reference: string;
  readonly customerName: string;
}

type TargetType = 'invoice' | 'customer';

export function DestinationForm({
  customers,
  invoices,
  hasMoreInvoices,
  initialInvoiceId,
  initialCustomerId,
}: {
  readonly customers: readonly DestinationCustomerOption[];
  readonly invoices: readonly DestinationInvoiceOption[];
  readonly hasMoreInvoices: boolean;
  readonly initialInvoiceId?: string;
  readonly initialCustomerId?: string;
}) {
  const [state, formAction] = useActionState(createDestinationAction, INITIAL_STATE);
  useFocusOnActionError(state);
  const { editedFields, markEdited } = useEditedFields(state);
  const validInitialInvoice =
    initialInvoiceId && invoices.some((invoice) => invoice.id === initialInvoiceId)
      ? initialInvoiceId
      : undefined;
  const validInitialCustomer =
    initialCustomerId && customers.some((customer) => customer.id === initialCustomerId)
      ? initialCustomerId
      : undefined;

  const [targetType, setTargetType] = useState<TargetType>(
    validInitialInvoice !== undefined
      ? 'invoice'
      : validInitialCustomer !== undefined
        ? 'customer'
        : invoices.length > 0
          ? 'invoice'
          : 'customer',
  );
  const [tenantId, setTenantId] = useState(
    validInitialInvoice ?? validInitialCustomer ?? invoices[0]?.id ?? customers[0]?.id ?? '',
  );

  const errors = visibleFieldErrors(state, editedFields);
  const showError = shouldShowFormError(state, editedFields, errors);

  function selectType(nextType: TargetType) {
    markEdited('targetId');
    setTargetType(nextType);
    if (nextType === 'invoice') {
      setTenantId(validInitialInvoice ?? invoices[0]?.id ?? '');
    } else {
      setTenantId(validInitialCustomer ?? customers[0]?.id ?? '');
    }
  }

  const options =
    targetType === 'invoice'
      ? invoices.map((invoice) => ({
          id: invoice.id,
          label: `${invoice.reference} · ${invoice.customerName}`,
        }))
      : customers.map((customer) => ({ id: customer.id, label: customer.name }));

  return (
    <form action={formAction} onReset={keepFormValues} className={ui.formGrid} noValidate>
      {showError && state.message ? <FormError message={state.message} /> : null}
      <input type="hidden" name="targetType" value={targetType} />

      <fieldset className={ui.field} style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className={ui.fieldLabel} style={{ marginBottom: '0.4rem' }}>
          Who is it for?
        </legend>
        <div className={styles.targetSwitch}>
          <label
            className={`${styles.targetOption ?? ''} ${invoices.length === 0 ? (styles.targetOptionDisabled ?? '') : ''}`}
          >
            <input
              type="radio"
              name="targetTypeChoice"
              value="invoice"
              className={styles.targetInput}
              checked={targetType === 'invoice'}
              disabled={invoices.length === 0}
              onChange={() => selectType('invoice')}
            />
            <span className={styles.targetTitle}>Invoice</span>
            <span className={styles.targetHint}>Counts toward the amount due on that invoice.</span>
          </label>
          <label
            className={`${styles.targetOption ?? ''} ${customers.length === 0 ? (styles.targetOptionDisabled ?? '') : ''}`}
          >
            <input
              type="radio"
              name="targetTypeChoice"
              value="customer"
              className={styles.targetInput}
              checked={targetType === 'customer'}
              disabled={customers.length === 0}
              onChange={() => selectType('customer')}
            />
            <span className={styles.targetTitle}>Customer account</span>
            <span className={styles.targetHint}>
              Belongs to the customer without counting toward an invoice.
            </span>
          </label>
        </div>
      </fieldset>

      <div className={ui.field}>
        <label htmlFor="destination-target" className={ui.fieldLabel}>
          {targetType === 'invoice' ? 'Invoice' : 'Customer'}
        </label>
        <select
          id="destination-target"
          name="targetId"
          className={ui.select}
          value={tenantId}
          onChange={(event) => {
            markEdited('targetId');
            setTenantId(event.target.value);
          }}
          aria-invalid={errors.targetId ? true : undefined}
          aria-describedby={errors.targetId ? 'destination-target-error' : undefined}
        >
          {options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
        {targetType === 'invoice' && hasMoreInvoices ? (
          <p className={ui.fieldHint}>
            These are the newest {invoices.length}. For an older one,{' '}
            <Link href="/invoices" className={ui.rowLink}>
              find the invoice
            </Link>{' '}
            and issue the address there.
          </p>
        ) : null}
        {errors.targetId ? (
          <p id="destination-target-error" className={ui.fieldError}>
            {errors.targetId}
          </p>
        ) : null}
      </div>

      <div className={ui.formActions}>
        <SubmitButton pendingText="Issuing address…">Issue address</SubmitButton>
        <Link href="/destinations" className={`${ui.btn} ${ui.btnGhost ?? ''}`}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
