import { randomInt } from 'node:crypto';

import { isApiClientError, type ApiClient, type CreateInvoiceInput } from '../api-client';

const SANDBOX_CUSTOMER_REF = 'sandbox';
/** Total across all visitors. Stops the public form from filling the disk. */
const SANDBOX_INVOICE_LIMIT = 5000;
const REFERENCE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export class SandboxFullError extends Error {}

async function sandboxCustomerId(api: ApiClient): Promise<string> {
  const find = async () => {
    const page = await api.getCustomersPage({ q: SANDBOX_CUSTOMER_REF });
    return page.items.find((customer) => customer.externalRef === SANDBOX_CUSTOMER_REF);
  };

  const existing = await find();
  if (existing) {
    if (existing.invoiceCount >= SANDBOX_INVOICE_LIMIT) {
      throw new SandboxFullError();
    }
    return existing.id;
  }
  try {
    const created = await api.createCustomer({
      name: 'Sandbox visitors',
      externalRef: SANDBOX_CUSTOMER_REF,
    });
    return created.id;
  } catch (error) {
    // Another visitor created it between the two calls.
    const winner =
      isApiClientError(error) && error.code === 'customer_exists' ? await find() : null;
    if (!winner) {
      throw error;
    }
    return winner.id;
  }
}

/** Creates a payable invoice that belongs to no real customer. */
export async function createSandboxInvoice(
  api: ApiClient,
  bill: Pick<CreateInvoiceInput, 'amountMinor' | 'assetContractId'>,
): Promise<string> {
  const customerId = await sandboxCustomerId(api);
  const suffix = Array.from(
    { length: 6 },
    () => REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)],
  ).join('');
  const invoice = await api.createInvoice({ customerId, reference: `TRY-${suffix}`, ...bill });
  return invoice.id;
}
