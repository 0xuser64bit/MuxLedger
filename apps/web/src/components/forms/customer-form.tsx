'use client';

import { Link } from '../app-link';
import { useActionState, useState } from 'react';

import { createCustomerAction } from '../../app/actions/customers';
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

const INITIAL_STATE: ActionState = { status: 'idle', message: null };

export function CustomerForm() {
  const [state, formAction] = useActionState(createCustomerAction, INITIAL_STATE);
  useFocusOnActionError(state);
  const { editedFields, markEdited } = useEditedFields(state);
  const [name, setName] = useState('');
  const [externalRef, setExternalRef] = useState('');
  const errors = visibleFieldErrors(state, editedFields);
  const showError = shouldShowFormError(state, editedFields, errors);

  return (
    <form action={formAction} onReset={keepFormValues} className={ui.formGrid} noValidate>
      {showError && state.message ? <FormError message={state.message} /> : null}

      <div className={ui.field}>
        <div className={ui.fieldLabelRow}>
          <label htmlFor="customer-name" className={ui.fieldLabel}>
            Customer name
          </label>
          <span className={ui.fieldHint}>Required</span>
        </div>
        <input
          id="customer-name"
          name="name"
          className={ui.input}
          value={name}
          onChange={(event) => {
            markEdited('name');
            setName(event.target.value);
          }}
          placeholder="e.g. Northstar Studio"
          maxLength={200}
          required
          autoFocus
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? 'customer-name-error' : undefined}
        />
        {errors.name ? (
          <p id="customer-name-error" className={ui.fieldError}>
            {errors.name}
          </p>
        ) : null}
      </div>

      <div className={ui.field}>
        <div className={ui.fieldLabelRow}>
          <label htmlFor="customer-external-ref" className={ui.fieldLabel}>
            External reference
          </label>
          <span className={ui.fieldHint}>Optional · must be unique</span>
        </div>
        <input
          id="customer-external-ref"
          name="externalRef"
          className={ui.input}
          value={externalRef}
          onChange={(event) => {
            markEdited('externalRef');
            setExternalRef(event.target.value);
          }}
          placeholder="e.g. CRM-1042"
          maxLength={200}
          autoComplete="off"
          aria-invalid={errors.externalRef ? true : undefined}
          aria-describedby={
            errors.externalRef
              ? 'customer-external-error customer-external-hint'
              : 'customer-external-hint'
          }
        />
        <p id="customer-external-hint" className={ui.fieldHint}>
          Match this customer to your CRM or billing system. Leave empty if not needed.
        </p>
        {errors.externalRef ? (
          <p id="customer-external-error" className={ui.fieldError}>
            {errors.externalRef}
          </p>
        ) : null}
      </div>

      <div className={ui.formActions}>
        <SubmitButton pendingText="Creating customer…">Create customer</SubmitButton>
        <Link href="/customers" className={`${ui.btn} ${ui.btnGhost ?? ''}`}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
