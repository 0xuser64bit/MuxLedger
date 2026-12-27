import { z } from 'zod';

import { COMMA_MESSAGE, parseAmountToMinor } from '../amount';

type FieldErrors = Readonly<Record<string, string>>;

type ParsedInput<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly fieldErrors: FieldErrors };

function collectFieldErrors(error: z.ZodError): FieldErrors {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === 'string' && errors[key] === undefined) {
      errors[key] = issue.message;
    }
  }
  return errors;
}

const customerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Enter a customer name.')
    .max(200, 'Keep the name under 200 characters.'),
  externalRef: z
    .string()
    .trim()
    .max(200, 'Keep the external reference under 200 characters.')
    .optional()
    .transform((value) => (value === undefined || value.length === 0 ? null : value)),
});

type CustomerFormInput = z.infer<typeof customerSchema>;

export function parseCustomerForm(formData: FormData): ParsedInput<CustomerFormInput> {
  const rawName = formData.get('name');
  const rawExternalRef = formData.get('externalRef');
  const result = customerSchema.safeParse({
    name: typeof rawName === 'string' ? rawName : '',
    externalRef: typeof rawExternalRef === 'string' ? rawExternalRef : undefined,
  });
  if (!result.success) {
    return { ok: false, fieldErrors: collectFieldErrors(result.error) };
  }
  return { ok: true, data: result.data };
}

const invoiceBaseSchema = z.object({
  customerId: z.uuid('Select a customer.'),
  reference: z
    .string()
    .trim()
    .min(1, 'Enter an invoice reference.')
    .max(100, 'Keep the reference under 100 characters.'),
});

interface InvoiceFormInput {
  readonly customerId: string;
  readonly reference: string;
  readonly amountMinor: string;
}

export function parseInvoiceForm(
  formData: FormData,
  decimals: number | undefined,
): ParsedInput<InvoiceFormInput> {
  const rawCustomerId = formData.get('customerId');
  const rawReference = formData.get('reference');
  const rawAmount = formData.get('amount');

  const base = invoiceBaseSchema.safeParse({
    customerId: typeof rawCustomerId === 'string' ? rawCustomerId : '',
    reference: typeof rawReference === 'string' ? rawReference : '',
  });

  const fieldErrors: Record<string, string> = base.success
    ? {}
    : { ...collectFieldErrors(base.error) };

  const amountResult = parseAmountToMinor(
    typeof rawAmount === 'string' ? rawAmount : '',
    decimals ?? 0,
  );
  if (!amountResult.ok) {
    if (amountResult.reason === 'zero') {
      fieldErrors.amount = 'Amount must be greater than zero.';
    } else if (amountResult.reason === 'overflow') {
      fieldErrors.amount = 'Amount exceeds the maximum supported i128 value.';
    } else if (amountResult.reason === 'comma') {
      fieldErrors.amount = COMMA_MESSAGE;
    } else if (decimals === undefined) {
      fieldErrors.amount = 'Enter a positive whole number of base units.';
    } else {
      fieldErrors.amount = `Enter a positive amount with up to ${decimals} decimal place${decimals === 1 ? '' : 's'}.`;
    }
  }

  if (!base.success || !amountResult.ok) {
    return { ok: false, fieldErrors };
  }

  return {
    ok: true,
    data: {
      customerId: base.data.customerId,
      reference: base.data.reference,
      amountMinor: amountResult.amountMinor,
    },
  };
}

const destinationSchema = z.object({
  invoiceId: z.uuid('Select an invoice.').optional(),
  customerId: z.uuid('Select a customer.').optional(),
});

type DestinationFormInput = { readonly invoiceId: string } | { readonly customerId: string };

export function parseDestinationForm(formData: FormData): ParsedInput<DestinationFormInput> {
  const targetType = formData.get('targetType');
  const rawId = formData.get('targetId');
  const id = typeof rawId === 'string' ? rawId : '';

  if (targetType === 'invoice') {
    const parsed = destinationSchema.safeParse({ invoiceId: id });
    if (!parsed.success || parsed.data.invoiceId === undefined) {
      return { ok: false, fieldErrors: { targetId: 'Select an invoice.' } };
    }
    return { ok: true, data: { invoiceId: parsed.data.invoiceId } };
  }

  if (targetType === 'customer') {
    const parsed = destinationSchema.safeParse({ customerId: id });
    if (!parsed.success || parsed.data.customerId === undefined) {
      return { ok: false, fieldErrors: { targetId: 'Select a customer.' } };
    }
    return { ok: true, data: { customerId: parsed.data.customerId } };
  }

  return { ok: false, fieldErrors: { targetId: 'Choose who the address belongs to.' } };
}

export function parseInvoiceIdField(formData: FormData): string | null {
  const raw = formData.get('invoiceId');
  const parsed = z.uuid().safeParse(typeof raw === 'string' ? raw : '');
  return parsed.success ? parsed.data : null;
}
