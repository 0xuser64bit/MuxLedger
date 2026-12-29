import { describe, expect, it } from 'vitest';

import { ApiClientError, apiErrorMessage, createApiClient } from '../src/lib/api-client.js';

const CUSTOMER = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Acme',
  externalRef: 'crm-1',
  createdAt: '2026-12-16T12:00:00.000Z',
} as const;

const INVOICE = {
  id: '00000000-0000-4000-8000-000000000002',
  customerId: CUSTOMER.id,
  reference: 'INV-001',
  assetContractId: 'CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526',
  amountMinor: '10000000',
  paidAmountMinor: '0',
  outstandingAmountMinor: '10000000',
  status: 'unpaid',
  createdAt: '2026-12-16T12:00:00.000Z',
} as const;

const DESTINATION = {
  id: '00000000-0000-4000-8000-000000000003',
  address: 'WANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY76AAAAAAAAAAAA4EDE',
  contractId: 'CANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY77BAW',
  muxedId: '7',
  customerId: CUSTOMER.id,
  invoiceId: INVOICE.id,
  createdAt: '2026-12-16T12:00:00.000Z',
} as const;

const PAYMENT = {
  eventId: '0026967111809277952-0000000000',
  contractId: DESTINATION.contractId,
  assetContractId: INVOICE.assetContractId,
  muxedId: '7',
  destinationId: DESTINATION.id,
  invoiceId: INVOICE.id,
  customerId: CUSTOMER.id,
  fromAddress: 'GD66IDID76GFI3D7E3KQ4IKSZGA3YFQ764NGW4ULMN3JCM3RO4MPONIG',
  amountMinor: '9007199254740993',
  txHash: '61de46418d014d841700a3347a0786fb488dca2f26204268668171aedfd59794',
  ledger: 6278770,
  transactionIndex: 42,
  operationIndex: 0,
  eventLedgerClosedAt: '2026-12-16T10:38:24Z',
  ingestedAt: '2026-12-16T12:00:00.000Z',
} as const;

const STATUS = {
  network: 'testnet',
  contractId: DESTINATION.contractId,
  assetContractId: INVOICE.assetContractId,
  rpcUrl: 'https://soroban-testnet.stellar.org',
  ingestion: {
    enabled: true,
    pollIntervalMs: 5000,
    confirmationLag: 1,
    streams: [
      {
        assetContractId: INVOICE.assetContractId,
        streamKey: `testnet:${INVOICE.assetContractId}:${DESTINATION.contractId}`,
        cursor: {
          nextLedger: 6278771,
          updatedAt: '2026-12-16T12:00:00.000Z',
          lastPolledAt: '2026-12-16T12:00:05.000Z',
          lastStatus: 'processed',
          lastErrorCode: null,
          latestLedger: 6278772,
          oldestLedger: 6157813,
        },
      },
    ],
  },
} as const;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function setup(body: unknown, status = 200) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    return jsonResponse(body, status);
  };
  const client = createApiClient({
    baseUrl: 'https://api.example.test/',
    token: 'secret-token-value',
    fetchImpl,
  });
  return { client, calls };
}

const PAYMENT_WITH_REFUND = {
  ...PAYMENT,
  paymentRef: 'a'.repeat(64),
  refundedAmountMinor: null,
};

describe('createApiClient reads', () => {
  it('sends authenticated, uncached requests and validates responses', async () => {
    const { client, calls } = setup([CUSTOMER]);
    const customers = await client.getCustomers();
    expect(customers).toEqual([CUSTOMER]);
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call).toBeDefined();
    if (!call) throw new Error('missing call');
    expect(call.url).toBe('https://api.example.test/v1/customers');
    expect(call.init?.method).toBe('GET');
    expect(call.init?.cache).toBe('no-store');
    expect(call.init?.headers).toMatchObject({
      accept: 'application/json',
      authorization: 'Bearer secret-token-value',
    });
    expect(call.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('encodes ids and builds filters and pagination queries', async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
      calls.push({ url, init });
      return jsonResponse(url.includes('/v1/customers/') ? CUSTOMER : []);
    };
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      token: 'secret-token-value',
      fetchImpl,
    });

    await client.getCustomer(CUSTOMER.id);
    await client.getDestinations({
      customerId: CUSTOMER.id,
      invoiceId: INVOICE.id,
    });
    await client.getPayments({
      invoiceId: INVOICE.id,
      customerId: CUSTOMER.id,
      destinationId: DESTINATION.id,
      unmatched: false,
      limit: 25,
      offset: 10,
    });

    expect(calls.map((call) => call.url)).toEqual([
      `https://api.example.test/v1/customers/${CUSTOMER.id}`,
      `https://api.example.test/v1/destinations?customerId=${CUSTOMER.id}&invoiceId=${INVOICE.id}`,
      `https://api.example.test/v1/payments?invoiceId=${INVOICE.id}&customerId=${CUSTOMER.id}&destinationId=${DESTINATION.id}&unmatched=false&limit=25&offset=10`,
    ]);
  });

  it('validates invoice, destination, payment, and status payloads', async () => {
    const fetchImpl = async (url: string): Promise<Response> => {
      if (url.endsWith(`/invoices/${INVOICE.id}`)) return jsonResponse(INVOICE);
      if (url.endsWith('/destinations')) return jsonResponse([DESTINATION]);
      if (url.endsWith(`/destinations/${DESTINATION.id}`)) return jsonResponse(DESTINATION);
      if (url.endsWith('/payments')) return jsonResponse([PAYMENT_WITH_REFUND]);
      if (url.endsWith('/status')) return jsonResponse(STATUS);
      return jsonResponse({}, 404);
    };
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      token: 'secret-token-value',
      fetchImpl,
    });

    expect(await client.getInvoice(INVOICE.id)).toEqual(INVOICE);
    expect(await client.getDestinations()).toEqual([DESTINATION]);
    expect(await client.getDestination(DESTINATION.id)).toEqual(DESTINATION);
    expect(await client.getPayments()).toEqual([PAYMENT_WITH_REFUND]);
    expect(await client.getStatus()).toEqual(STATUS);
    expect(await client.getCustomer(CUSTOMER.id).catch(() => null)).toBeNull();
  });

  it('accepts a null ingestion cursor in status responses', async () => {
    const { client } = setup({
      ...STATUS,
      ingestion: {
        ...STATUS.ingestion,
        enabled: false,
        streams: [{ ...STATUS.ingestion.streams[0], cursor: null }],
      },
    });
    await expect(client.getStatus()).resolves.toMatchObject({
      ingestion: { enabled: false, streams: [{ cursor: null }] },
    });
  });
});

describe('createApiClient writes', () => {
  it('posts JSON bodies with the bearer token and returns validated records', async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    let nextBody: unknown = CUSTOMER;
    const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
      calls.push({ url, init });
      return jsonResponse(nextBody, 201);
    };
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      token: 'secret-token-value',
      fetchImpl,
    });

    await expect(client.createCustomer({ name: 'Acme', externalRef: 'crm-1' })).resolves.toEqual(
      CUSTOMER,
    );
    const customerCall = calls[0];
    expect(customerCall).toBeDefined();
    if (!customerCall) throw new Error('missing call');
    expect(customerCall.url).toBe('https://api.example.test/v1/customers');
    expect(customerCall.init?.method).toBe('POST');
    expect(customerCall.init?.headers).toMatchObject({
      authorization: 'Bearer secret-token-value',
      'content-type': 'application/json',
      accept: 'application/json',
    });
    expect(JSON.parse(String(customerCall.init?.body))).toEqual({
      name: 'Acme',
      externalRef: 'crm-1',
    });

    const createdInvoice = {
      id: INVOICE.id,
      customerId: INVOICE.customerId,
      reference: INVOICE.reference,
      assetContractId: INVOICE.assetContractId,
      amountMinor: INVOICE.amountMinor,
      createdAt: INVOICE.createdAt,
      destination: { address: DESTINATION.address },
    };
    nextBody = createdInvoice;
    await expect(
      client.createInvoice({
        customerId: CUSTOMER.id,
        reference: 'INV-001',
        amountMinor: '10000000',
      }),
    ).resolves.toEqual(createdInvoice);
    // Without its address nobody could pay it.
    expect(JSON.parse(String(calls[1]?.init?.body))).toMatchObject({ issueAddress: true });

    nextBody = DESTINATION;
    await expect(client.createDestination({ invoiceId: INVOICE.id })).resolves.toEqual(DESTINATION);
    expect(calls).toHaveLength(3);
    expect(calls.map((call) => call.url)).toEqual([
      'https://api.example.test/v1/customers',
      'https://api.example.test/v1/invoices',
      'https://api.example.test/v1/destinations',
    ]);
  });
});

describe('createApiClient failures', () => {
  async function captureError(promise: Promise<unknown>): Promise<ApiClientError> {
    try {
      await promise;
    } catch (error) {
      expect(error).toBeInstanceOf(ApiClientError);
      return error as ApiClientError;
    }
    throw new Error('Expected ApiClientError');
  }

  it('maps API error envelopes to safe messages without echoing raw server text', async () => {
    const fetchImpl = async (): Promise<Response> =>
      jsonResponse(
        {
          error: {
            code: 'customer_exists',
            message: 'raw server text with secret internals',
            requestId: 'req-1',
          },
        },
        409,
      );
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      token: 'secret-token-value',
      fetchImpl,
    });

    const error = await captureError(client.createCustomer({ name: 'Acme' }));
    expect(error).toMatchObject({ kind: 'http', status: 409, code: 'customer_exists' });
    expect(error.message).toBe('A customer with that external reference already exists.');
    expect(error.message).not.toContain('secret internals');
  });

  it('handles non-JSON error bodies and unknown codes safely', async () => {
    const fetchImpl = async (): Promise<Response> =>
      new Response('raw html failure', { status: 503 });
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      token: 'secret-token-value',
      fetchImpl,
    });
    const error = await captureError(client.getPayments());
    expect(error).toMatchObject({ kind: 'http', status: 503, code: null });
    expect(error.message).not.toContain('raw html');
  });

  it('rejects malformed success responses and schema drift', async () => {
    for (const body of [
      { not: 'an array' },
      [{ ...CUSTOMER, id: 'not-a-uuid' }],
      [{ ...PAYMENT_WITH_REFUND, amountMinor: '-1' }],
      [{ ...PAYMENT_WITH_REFUND, ledger: '6278770' }],
    ]) {
      const { client } = setup(body);
      const error = await captureError(client.getPayments());
      expect(error).toMatchObject({ kind: 'invalid_response', status: 200 });
    }

    const invalidJsonClient = createApiClient({
      baseUrl: 'https://api.example.test',
      token: 'secret-token-value',
      fetchImpl: async () => new Response('not-json', { status: 200 }),
    });
    expect(await captureError(invalidJsonClient.getCustomers())).toMatchObject({
      kind: 'invalid_response',
    });
  });

  it('maps network failures and timeouts without leaking transport details', async () => {
    const networkClient = createApiClient({
      baseUrl: 'https://api.example.test',
      token: 'secret-token-value',
      fetchImpl: async () => {
        throw new TypeError('connect ECONNREFUSED internal-host:3001 token=secret-token-value');
      },
    });
    const networkError = await captureError(networkClient.getCustomers());
    expect(networkError).toMatchObject({ kind: 'network', status: null, code: null });
    expect(networkError.message).not.toContain('internal-host');
    expect(networkError.message).not.toContain('secret-token-value');

    const slowClient = createApiClient({
      baseUrl: 'https://api.example.test',
      token: 'secret-token-value',
      timeoutMs: 5,
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted', 'AbortError'));
          });
        }),
    });
    expect(await captureError(slowClient.getCustomers())).toMatchObject({ kind: 'timeout' });
  });

  it('maps API error codes to fixed public copy', () => {
    expect(apiErrorMessage('invoice_exists', 409)).toBe(
      'An invoice with that reference already exists.',
    );
    expect(apiErrorMessage('unauthorized', 401)).toBe(
      'The operator API rejected the server credentials.',
    );
    expect(apiErrorMessage('validation_error', 400)).toBe(
      'Check the submitted values and try again.',
    );
    expect(apiErrorMessage('unknown_code', 404)).toBe('That record could not be found.');
    expect(apiErrorMessage('unknown_code', 500)).toBe(
      'The MuxLedger API encountered an error. Try again shortly.',
    );
    expect(apiErrorMessage(null, null)).toBe(
      'The request could not be completed. Check the values and try again.',
    );
  });
});

describe('createApiClient operator views', () => {
  const CUSTOMER_ITEM = {
    ...CUSTOMER,
    invoiceCount: 2,
    byAsset: [
      {
        assetContractId: INVOICE.assetContractId,
        receivedAmountMinor: '1050',
        outstandingAmountMinor: '500',
      },
    ],
  };
  const INVOICE_ITEM = { ...INVOICE, customerName: 'Acme' };
  const DESTINATION_ITEM = {
    ...DESTINATION,
    customerName: 'Acme',
    invoiceReference: INVOICE.reference,
  };
  const PAYMENT_ITEM = {
    refundedAmountMinor: null,
    ...PAYMENT,
    customerName: 'Acme',
    invoiceReference: INVOICE.reference,
  };
  const PAGE = { total: 1, limit: 25, offset: 0 };

  async function capture(promise: Promise<unknown>): Promise<ApiClientError> {
    try {
      await promise;
    } catch (error) {
      expect(error).toBeInstanceOf(ApiClientError);
      return error as ApiClientError;
    }
    throw new Error('Expected ApiClientError');
  }

  it('fetches and validates all operator read models with query encoding', async () => {
    const calls: string[] = [];
    const fetchImpl = async (url: string): Promise<Response> => {
      calls.push(url);
      if (url.includes('/operator/overview')) {
        return jsonResponse({
          counts: {
            customers: 1,
            invoices: 1,
            destinations: 1,
            payments: 1,
            unmatchedPayments: 1,
            invoiceAttributedPayments: 1,
            openInvoices: 1,
          },
          byAsset: [
            {
              assetContractId: INVOICE.assetContractId,
              expectedAmountMinor: '1000',
              receivedAmountMinor: '250',
              outstandingAmountMinor: '750',
            },
          ],
          recentPayments: [PAYMENT_ITEM],
          attentionInvoices: [INVOICE_ITEM],
        });
      }
      if (url.includes('/operator/customers/')) return jsonResponse(CUSTOMER_ITEM);
      if (url.includes('/operator/customers')) {
        return jsonResponse({
          items: [CUSTOMER_ITEM],
          ...PAGE,
          byAsset: [
            {
              assetContractId: INVOICE.assetContractId,
              receivedAmountMinor: '1050',
              outstandingAmountMinor: '500',
            },
          ],
        });
      }
      if (url.includes('/operator/invoices')) {
        return jsonResponse({
          items: [INVOICE_ITEM],
          ...PAGE,
          counts: { all: 1, unpaid: 0, partial: 1, paid: 0, overpaid: 0 },
          byAsset: [
            {
              assetContractId: INVOICE.assetContractId,
              expectedAmountMinor: '1000',
              receivedAmountMinor: '250',
              outstandingAmountMinor: '750',
            },
          ],
        });
      }
      if (url.includes('/operator/destinations')) {
        return jsonResponse({
          items: [DESTINATION_ITEM],
          ...PAGE,
          counts: { invoiceLinked: 1, customerOnly: 0 },
        });
      }
      if (url.includes('/operator/payments')) {
        return jsonResponse({
          items: [PAYMENT_ITEM],
          ...PAGE,
          counts: { all: 1, invoice: 1, customer: 0, unmatched: 0 },
          byAsset: [{ assetContractId: INVOICE.assetContractId, amountMinor: '900' }],
        });
      }
      return jsonResponse({}, 404);
    };
    const client = createApiClient({
      baseUrl: 'https://api.example.test/',
      token: 'secret-token-value',
      fetchImpl,
    });

    await expect(client.getOverview()).resolves.toMatchObject({
      counts: { openInvoices: 1 },
      recentPayments: [PAYMENT_ITEM],
    });
    await expect(
      client.getCustomersPage({ q: 'acme co', limit: 25, offset: 25 }),
    ).resolves.toMatchObject({ items: [CUSTOMER_ITEM], total: 1 });
    await expect(
      client.getInvoicesPage({ status: 'partial', q: 'INV', limit: 25, offset: 0 }),
    ).resolves.toMatchObject({ counts: { partial: 1 } });
    await expect(client.getDestinationsPage({ q: 'W…' })).resolves.toMatchObject({
      counts: { invoiceLinked: 1 },
    });
    await expect(
      client.getPaymentsPage({ attribution: 'invoice', q: 'tx', limit: 25, offset: 50 }),
    ).resolves.toMatchObject({ byAsset: [{ amountMinor: '900' }] });
    await expect(client.getCustomerSummary(CUSTOMER.id)).resolves.toEqual(CUSTOMER_ITEM);
    const customerId = CUSTOMER.id;
    await client.getInvoicesPage({ customerId, limit: 10 });
    await client.getDestinationsPage({ customerId });
    await client.getPaymentsPage({ customerId });
    await client.exportPayments({ q: 'tx', customerId, attribution: 'invoice' });
    await client.exportInvoices({ status: 'partial' });

    expect(calls).toEqual([
      'https://api.example.test/v1/operator/overview',
      'https://api.example.test/v1/operator/customers?q=acme+co&limit=25&offset=25',
      'https://api.example.test/v1/operator/invoices?q=INV&status=partial&limit=25&offset=0',
      'https://api.example.test/v1/operator/destinations?q=W%E2%80%A6',
      'https://api.example.test/v1/operator/payments?q=tx&attribution=invoice&limit=25&offset=50',
      `https://api.example.test/v1/operator/customers/${customerId}`,
      `https://api.example.test/v1/operator/invoices?customerId=${customerId}&limit=10`,
      `https://api.example.test/v1/operator/destinations?customerId=${customerId}`,
      `https://api.example.test/v1/operator/payments?customerId=${customerId}`,
      `https://api.example.test/v1/operator/payments/export?q=tx&customerId=${customerId}&attribution=invoice`,
      'https://api.example.test/v1/operator/invoices/export?status=partial',
    ]);
  });

  it('lists failed webhooks and sends one again without a body', async () => {
    const calls: { url: string; init?: RequestInit | undefined }[] = [];
    const delivery = {
      id: 'msg_1',
      eventType: 'invoice.paid',
      status: 'pending',
      attempts: 0,
      lastResponse: '500',
      createdAt: '2026-12-16T00:00:00.000Z',
      deliveredAt: null,
    };
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      token: 'secret-token-value',
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        return url.endsWith('/retry')
          ? jsonResponse(delivery)
          : jsonResponse({
              enabled: true,
              counts: { pending: 0, delivered: 0, failed: 1 },
              items: [{ ...delivery, status: 'failed', attempts: 8 }],
            });
      },
    });

    await expect(
      client.getWebhookDeliveries({ status: 'failed', limit: 100 }),
    ).resolves.toMatchObject({ counts: { failed: 1 } });
    await expect(client.retryWebhookDelivery('msg_1')).resolves.toEqual(delivery);
    expect(calls.map(({ url }) => url)).toEqual([
      'https://api.example.test/v1/webhooks/deliveries?status=failed&limit=100',
      'https://api.example.test/v1/webhooks/deliveries/msg_1/retry',
    ]);
    // A JSON content type with no body is an invalid request to the API.
    expect(calls[1]?.init?.headers).not.toHaveProperty('content-type');
  });

  it('rejects malformed operator payloads', async () => {
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      token: 'secret-token-value',
      fetchImpl: async () =>
        jsonResponse({
          items: [],
          total: 0,
          limit: 25,
          offset: 0,
          byAsset: [
            {
              assetContractId: INVOICE.assetContractId,
              receivedAmountMinor: '-1',
              outstandingAmountMinor: '0',
            },
          ],
        }),
    });
    const error = await capture(client.getCustomersPage());
    expect(error).toMatchObject({ kind: 'invalid_response' });
  });

  it('times out when response headers arrive but the body stalls', async () => {
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      token: 'secret-token-value',
      timeoutMs: 5,
      fetchImpl: (_url, init) =>
        Promise.resolve(
          new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                init?.signal?.addEventListener('abort', () => {
                  controller.error(new DOMException('The operation was aborted', 'AbortError'));
                });
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        ),
    });
    const error = await capture(client.getCustomers());
    expect(error).toMatchObject({ kind: 'timeout', status: null, code: null });
  });
});
