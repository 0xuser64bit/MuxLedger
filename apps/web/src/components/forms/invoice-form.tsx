'use client';

import { Link } from '../app-link';
import { useActionState, useState } from 'react';

import { createInvoiceAction } from '../../app/actions/invoices';
import type { AssetDisplayConfig, ListedAsset } from '../../config/env';
import type { ActionState } from '../../lib/action-state';
import { keepFormValues } from '../../lib/client/keep-form-values';
import {
  shouldShowFormError,
  useEditedFields,
  visibleFieldErrors,
} from '../../lib/client/use-edited-fields';
import { useFocusOnActionError } from '../../lib/client/use-focus-on-action-error';
import { formatAmount, groupDecimalString, parseAmountToMinor } from '../../lib/amount';
import { SubmitButton } from '../submit-button';
import { FormError } from '../form-message';
import ui from '../ui.module.css';
import styles from '../forms.module.css';

const INITIAL_STATE: ActionState = { status: 'idle', message: null };

export interface CustomerOption {
  readonly id: string;
  readonly name: string;
}

export function InvoiceForm({
  customers,
  mainAsset,
  moreAssets,
  initialCustomerId,
}: {
  readonly customers: readonly CustomerOption[];
  readonly mainAsset: AssetDisplayConfig | null;
  readonly moreAssets: readonly ListedAsset[];
  readonly initialCustomerId?: string;
}) {
  const [state, formAction] = useActionState(createInvoiceAction, INITIAL_STATE);
  useFocusOnActionError(state);
  const { editedFields, markEdited } = useEditedFields(state);
  const defaultCustomerId =
    initialCustomerId && customers.some((customer) => customer.id === initialCustomerId)
      ? initialCustomerId
      : (customers[0]?.id ?? '');
  const [customerId, setCustomerId] = useState(defaultCustomerId);
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState('');
  const [assetContractId, setAssetContractId] = useState('');
  const asset = moreAssets.find(({ contractId }) => contractId === assetContractId) ?? mainAsset;
  const errors = visibleFieldErrors(state, editedFields);
  const showError = shouldShowFormError(state, editedFields, errors);

  const decimals = asset?.decimals ?? 0;
  const trimmedAmount = amount.trim();
  const parsedAmount =
    trimmedAmount.length > 0 ? parseAmountToMinor(trimmedAmount, decimals) : null;
  const previewAmountMinor = parsedAmount?.ok ? parsedAmount.amountMinor : null;

  return (
    <form action={formAction} onReset={keepFormValues} className={ui.formGrid} noValidate>
      {showError && state.message ? <FormError message={state.message} /> : null}

      <div className={ui.field}>
        <label htmlFor="invoice-customer" className={ui.fieldLabel}>
          Customer
        </label>
        <select
          id="invoice-customer"
          name="customerId"
          className={ui.select}
          value={customerId}
          onChange={(event) => {
            markEdited('customerId');
            setCustomerId(event.target.value);
          }}
          required
          aria-invalid={errors.customerId ? true : undefined}
          aria-describedby={errors.customerId ? 'invoice-customer-error' : undefined}
        >
          {customers.map((customer) => (
            <option key={customer.id} value={customer.id}>
              {customer.name}
            </option>
          ))}
        </select>
        {errors.customerId ? (
          <p id="invoice-customer-error" className={ui.fieldError}>
            {errors.customerId}
          </p>
        ) : null}
      </div>

      <div className={ui.field}>
        <div className={ui.fieldLabelRow}>
          <label htmlFor="invoice-reference" className={ui.fieldLabel}>
            Invoice reference
          </label>
          <span className={ui.fieldHint}>Unique</span>
        </div>
        <input
          id="invoice-reference"
          name="reference"
          className={ui.input}
          value={reference}
          onChange={(event) => {
            markEdited('reference');
            setReference(event.target.value);
          }}
          placeholder="e.g. INV-2026-014"
          maxLength={100}
          required
          autoComplete="off"
          aria-invalid={errors.reference ? true : undefined}
          aria-describedby={errors.reference ? 'invoice-reference-error' : undefined}
        />
        {errors.reference ? (
          <p id="invoice-reference-error" className={ui.fieldError}>
            {errors.reference}
          </p>
        ) : null}
      </div>

      {moreAssets.length === 0 ? null : (
        <div className={ui.field}>
          <label htmlFor="invoice-asset" className={ui.fieldLabel}>
            Asset
          </label>
          <select
            id="invoice-asset"
            name="asset"
            className={ui.select}
            value={assetContractId}
            onChange={(event) => {
              markEdited('asset');
              setAssetContractId(event.target.value);
            }}
            aria-invalid={errors.asset ? true : undefined}
            aria-describedby={errors.asset ? 'invoice-asset-error' : undefined}
          >
            <option value="">{mainAsset?.code}</option>
            {moreAssets.map(({ code, contractId }) => (
              <option key={contractId} value={contractId}>
                {code}
              </option>
            ))}
          </select>
          {errors.asset ? (
            <p id="invoice-asset-error" className={ui.fieldError}>
              {errors.asset}
            </p>
          ) : null}
        </div>
      )}

      <div className={ui.field}>
        <div className={ui.fieldLabelRow}>
          <label htmlFor="invoice-amount" className={ui.fieldLabel}>
            Expected amount {asset ? `(${asset.code})` : '(base units)'}
          </label>
          <span className={ui.fieldHint}>
            {asset
              ? `Up to ${asset.decimals} decimal place${asset.decimals === 1 ? '' : 's'}`
              : 'Whole base units'}
          </span>
        </div>
        <input
          id="invoice-amount"
          name="amount"
          className={ui.input}
          value={amount}
          onChange={(event) => {
            markEdited('amount');
            setAmount(event.target.value);
          }}
          placeholder={
            asset
              ? asset.decimals > 0
                ? `e.g. 10.${'0'.repeat(asset.decimals)}`
                : 'e.g. 10'
              : 'e.g. 10000000'
          }
          inputMode={asset ? 'decimal' : 'numeric'}
          required
          autoComplete="off"
          aria-invalid={errors.amount ? true : undefined}
          aria-describedby={
            errors.amount ? 'invoice-amount-error invoice-amount-preview' : 'invoice-amount-preview'
          }
        />
        <p id="invoice-amount-preview" className={styles.amountPreview}>
          {previewAmountMinor !== null ? (
            <>
              <span>Stored as</span>
              <strong>{formatAmount(previewAmountMinor, asset)}</strong>
              <span>· {groupDecimalString(previewAmountMinor)} base units</span>
            </>
          ) : (
            <span>
              {asset
                ? 'Stored exactly, to the last decimal place.'
                : 'Enter a whole number of base units (for example 10000000).'}
            </span>
          )}
        </p>
        {errors.amount ? (
          <p id="invoice-amount-error" className={ui.fieldError}>
            {errors.amount}
          </p>
        ) : null}
      </div>

      <div className={ui.formActions}>
        <SubmitButton pendingText="Creating invoice…">Create invoice</SubmitButton>
        <Link href="/invoices" className={`${ui.btn} ${ui.btnGhost ?? ''}`}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
