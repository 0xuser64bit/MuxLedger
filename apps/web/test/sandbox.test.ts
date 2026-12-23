import { describe, expect, it, vi } from 'vitest';

import { ApiClientError, type ApiClient } from '../src/lib/api-client.js';
import { SandboxFullError, createSandboxInvoice } from '../src/lib/server/sandbox.js';

const SANDBOX = { id: 'sandbox-id', externalRef: 'sandbox', invoiceCount: 3 };

function fakeApi(pages: readonly object[][], createCustomer = vi.fn()) {
  const getCustomersPage = vi.fn();
  for (const items of pages) {
    getCustomersPage.mockResolvedValueOnce({ items });
  }
  const createInvoice = vi.fn().mockResolvedValue({ id: 'invoice-id' });
  const createDestination = vi.fn().mockResolvedValue({});
  const api = { getCustomersPage, createCustomer, createInvoice, createDestination };
  return { ...api, client: api as unknown as ApiClient };
}

describe('createSandboxInvoice', () => {
  it('creates an invoice with an address under the shared sandbox customer', async () => {
    // A real customer whose name matches the search must not be picked.
    const api = fakeApi([[{ id: 'other', externalRef: 'sandbox-ltd', invoiceCount: 0 }, SANDBOX]]);
    await expect(createSandboxInvoice(api.client, '250')).resolves.toBe('invoice-id');
    expect(api.createInvoice).toHaveBeenCalledWith({
      customerId: 'sandbox-id',
      reference: expect.stringMatching(/^TRY-[2-9A-Z]{6}$/) as string,
      amountMinor: '250',
    });
    expect(api.createDestination).toHaveBeenCalledWith({ invoiceId: 'invoice-id' });
  });

  it('uses the customer another visitor created at the same moment', async () => {
    const conflict = new ApiClientError('http', 'exists', 409, 'customer_exists');
    const api = fakeApi([[], [SANDBOX]], vi.fn().mockRejectedValue(conflict));
    await expect(createSandboxInvoice(api.client, '250')).resolves.toBe('invoice-id');
  });

  it('refuses once the whole sandbox is full', async () => {
    const api = fakeApi([[{ ...SANDBOX, invoiceCount: 5000 }]]);
    await expect(createSandboxInvoice(api.client, '250')).rejects.toThrow(SandboxFullError);
    expect(api.createInvoice).not.toHaveBeenCalled();
  });
});
