import { describe, expect, it } from 'vitest';

import {
  parseCustomerForm,
  parseDestinationForm,
  parseInvoiceForm,
  parseInvoiceIdField,
} from '../src/lib/server/action-validation.js';

const CUSTOMER_ID = '00000000-0000-4000-8000-000000000001';
const INVOICE_ID = '00000000-0000-4000-8000-000000000002';

describe('parseCustomerForm', () => {
  it('trims fields and normalizes an empty external reference to null', () => {
    const formData = new FormData();
    formData.set('name', '  Acme  ');
    formData.set('externalRef', '  crm-1 ');
    expect(parseCustomerForm(formData)).toEqual({
      ok: true,
      data: { name: 'Acme', externalRef: 'crm-1' },
    });

    const withoutRef = new FormData();
    withoutRef.set('name', 'Acme');
    withoutRef.set('externalRef', '   ');
    expect(parseCustomerForm(withoutRef)).toEqual({
      ok: true,
      data: { name: 'Acme', externalRef: null },
    });
  });

  it('returns static field errors without echoing input', () => {
    const formData = new FormData();
    formData.set('name', '   ');
    formData.set('externalRef', 'x'.repeat(201));
    const result = parseCustomerForm(formData);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fieldErrors.name).toBe('Enter a customer name.');
      expect(Object.keys(result.fieldErrors).sort()).toEqual(['externalRef', 'name']);
      expect(JSON.stringify(result)).not.toContain('xxxxxxxx');
    }
  });
});

describe('parseInvoiceForm', () => {
  function makeForm(amount: string, customerId = CUSTOMER_ID, reference = 'INV-001') {
    const formData = new FormData();
    formData.set('customerId', customerId);
    formData.set('reference', reference);
    formData.set('amount', amount);
    return formData;
  }

  it('converts decimal input to exact base units when asset decimals are configured', () => {
    expect(parseInvoiceForm(makeForm('10.5'), 7)).toEqual({
      ok: true,
      data: { customerId: CUSTOMER_ID, reference: 'INV-001', amountMinor: '105000000' },
    });
  });

  it('accepts whole base units when asset decimals are not configured', () => {
    expect(parseInvoiceForm(makeForm('10000000'), undefined)).toEqual({
      ok: true,
      data: { customerId: CUSTOMER_ID, reference: 'INV-001', amountMinor: '10000000' },
    });
  });

  it('reports field errors for invalid inputs and overflow', () => {
    const invalidCustomer = parseInvoiceForm(makeForm('10', 'nope'), 7);
    expect(invalidCustomer.ok).toBe(false);
    if (!invalidCustomer.ok) {
      expect(invalidCustomer.fieldErrors.customerId).toBe('Select a customer.');
    }

    const fractionalBaseUnits = parseInvoiceForm(makeForm('10.5'), undefined);
    expect(fractionalBaseUnits).toMatchObject({
      ok: false,
      fieldErrors: { amount: 'Enter a positive whole number of base units.' },
    });

    const tooPrecise = parseInvoiceForm(makeForm('1.12345678'), 7);
    expect(tooPrecise).toMatchObject({
      ok: false,
      fieldErrors: { amount: 'Enter a positive amount with up to 7 decimal places.' },
    });

    // "1,5" is one and a half in half of the world, so it is asked and not guessed.
    for (const amount of ['1,000', '1,000.50', '1,5']) {
      expect(parseInvoiceForm(makeForm(amount), 7)).toMatchObject({
        ok: false,
        fieldErrors: { amount: 'Write the amount without commas, like 1250.50.' },
      });
    }

    expect(parseInvoiceForm(makeForm('0'), 7)).toMatchObject({
      ok: false,
      fieldErrors: { amount: 'Amount must be greater than zero.' },
    });
    expect(
      parseInvoiceForm(makeForm('170141183460469231731687303715884105728'), undefined),
    ).toMatchObject({
      ok: false,
      fieldErrors: { amount: 'Amount exceeds the maximum supported i128 value.' },
    });
  });
});

describe('parseDestinationForm', () => {
  it('parses invoice and customer targets into distinct payloads', () => {
    const invoiceForm = new FormData();
    invoiceForm.set('targetType', 'invoice');
    invoiceForm.set('targetId', INVOICE_ID);
    expect(parseDestinationForm(invoiceForm)).toEqual({
      ok: true,
      data: { invoiceId: INVOICE_ID },
    });

    const customerForm = new FormData();
    customerForm.set('targetType', 'customer');
    customerForm.set('targetId', CUSTOMER_ID);
    expect(parseDestinationForm(customerForm)).toEqual({
      ok: true,
      data: { customerId: CUSTOMER_ID },
    });
  });

  it('rejects unknown targets and malformed ids', () => {
    const badType = new FormData();
    badType.set('targetType', 'other');
    badType.set('targetId', CUSTOMER_ID);
    expect(parseDestinationForm(badType).ok).toBe(false);

    const badId = new FormData();
    badId.set('targetType', 'invoice');
    badId.set('targetId', 'not-a-uuid');
    expect(parseDestinationForm(badId)).toEqual({
      ok: false,
      fieldErrors: { targetId: 'Select an invoice.' },
    });
  });
});

describe('parseInvoiceIdField', () => {
  it('returns valid UUIDs and null for malformed or missing values', () => {
    const valid = new FormData();
    valid.set('invoiceId', INVOICE_ID);
    expect(parseInvoiceIdField(valid)).toBe(INVOICE_ID);

    const bad = new FormData();
    bad.set('invoiceId', 'nope');
    expect(parseInvoiceIdField(bad)).toBeNull();
    expect(parseInvoiceIdField(new FormData())).toBeNull();
  });
});
