import { z } from 'zod';

const identifierSchema = z.uuid();
const timestampSchema = z.string().min(1);
const canonicalAmountSchema = z.string().regex(/^(0|[1-9][0-9]*)$/);
const positiveAmountSchema = z.string().regex(/^[1-9][0-9]*$/);

const signedAmountSchema = z.string().regex(/^(0|-?[1-9][0-9]*)$/);

const customerSchema = z.object({
  id: identifierSchema,
  name: z.string().min(1),
  externalRef: z.string().nullable(),
  createdAt: timestampSchema,
});

const invoiceStatusSchema = z.enum(['unpaid', 'partial', 'paid', 'overpaid']);

const invoiceRecordSchema = z.object({
  id: identifierSchema,
  customerId: identifierSchema,
  reference: z.string().min(1),
  assetContractId: z.string().min(1),
  amountMinor: positiveAmountSchema,
  createdAt: timestampSchema,
});

const newInvoiceSchema = invoiceRecordSchema.extend({
  destination: z.object({ address: z.string().min(1) }),
});

const invoiceSchema = invoiceRecordSchema.extend({
  paidAmountMinor: canonicalAmountSchema,
  outstandingAmountMinor: canonicalAmountSchema,
  status: invoiceStatusSchema,
});

const destinationSchema = z.object({
  id: identifierSchema,
  address: z.string().min(1),
  contractId: z.string().min(1),
  muxedId: z.string().regex(/^(0|[1-9][0-9]*)$/),
  customerId: identifierSchema,
  invoiceId: identifierSchema.nullable(),
  createdAt: timestampSchema,
});

const paymentSchema = z.object({
  eventId: z.string().min(1),
  contractId: z.string().min(1),
  assetContractId: z.string().min(1),
  muxedId: z.string().regex(/^(0|[1-9][0-9]*)$/),
  destinationId: identifierSchema.nullable(),
  invoiceId: identifierSchema.nullable(),
  customerId: identifierSchema.nullable(),
  fromAddress: z.string().min(1),
  amountMinor: positiveAmountSchema,
  txHash: z.string().min(1),
  ledger: z.number().int().nonnegative(),
  transactionIndex: z.number().int().nonnegative(),
  operationIndex: z.number().int().nonnegative(),
  eventLedgerClosedAt: timestampSchema,
  ingestedAt: timestampSchema,
});

const paymentWithRefundSchema = paymentSchema.extend({
  paymentRef: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .nullable(),
  refundedAmountMinor: positiveAmountSchema.nullable(),
});

const ingestionCursorSchema = z.object({
  nextLedger: z.number().int().nonnegative().nullable(),
  updatedAt: timestampSchema,
  lastPolledAt: timestampSchema.nullable(),
  lastStatus: z.enum(['idle', 'processed', 'failed']).nullable(),
  lastErrorCode: z.string().nullable(),
  latestLedger: z.number().int().nonnegative().nullable(),
  oldestLedger: z.number().int().nonnegative().nullable(),
});

const operatorStatusSchema = z.object({
  network: z.literal('testnet'),
  contractId: z.string().min(1),
  assetContractId: z.string().min(1),
  rpcUrl: z.string().min(1),
  ingestion: z.object({
    enabled: z.boolean(),
    pollIntervalMs: z.number().int().positive(),
    confirmationLag: z.number().int().nonnegative(),
    streams: z
      .array(
        z.object({
          assetContractId: z.string().min(1),
          streamKey: z.string().min(1),
          cursor: ingestionCursorSchema.nullable(),
        }),
      )
      .min(1),
  }),
});

const nonNegativeCountSchema = z.number().int().nonnegative();

const paginationFields = {
  total: nonNegativeCountSchema,
  limit: z.number().int().positive(),
  offset: nonNegativeCountSchema,
};

/** Amounts in different assets cannot be added up, so every total is a list. */
const customerTotalsSchema = z.array(
  z.object({
    assetContractId: z.string().min(1),
    receivedAmountMinor: canonicalAmountSchema,
    outstandingAmountMinor: canonicalAmountSchema,
  }),
);
const invoiceTotalsSchema = z.array(
  customerTotalsSchema.element.extend({ expectedAmountMinor: canonicalAmountSchema }),
);

const customerListItemSchema = customerSchema.extend({
  invoiceCount: nonNegativeCountSchema,
  byAsset: customerTotalsSchema,
});

const customersPageSchema = z.object({
  items: z.array(customerListItemSchema),
  ...paginationFields,
  byAsset: customerTotalsSchema,
});

const invoiceWithCustomerSchema = invoiceSchema.extend({
  customerName: z.string().min(1),
});

const invoicesPageSchema = z.object({
  items: z.array(invoiceWithCustomerSchema),
  ...paginationFields,
  counts: z.object({
    all: nonNegativeCountSchema,
    unpaid: nonNegativeCountSchema,
    partial: nonNegativeCountSchema,
    paid: nonNegativeCountSchema,
    overpaid: nonNegativeCountSchema,
  }),
  byAsset: invoiceTotalsSchema,
});

const destinationWithDisplaySchema = destinationSchema.extend({
  customerName: z.string().min(1),
  invoiceReference: z.string().min(1).nullable(),
});

const destinationsPageSchema = z.object({
  items: z.array(destinationWithDisplaySchema),
  ...paginationFields,
  counts: z.object({
    invoiceLinked: nonNegativeCountSchema,
    customerOnly: nonNegativeCountSchema,
  }),
});

const paymentWithDisplaySchema = paymentSchema.extend({
  refundedAmountMinor: positiveAmountSchema.nullable(),
  customerName: z.string().min(1).nullable(),
  invoiceReference: z.string().min(1).nullable(),
});

const paymentsPageSchema = z.object({
  items: z.array(paymentWithDisplaySchema),
  ...paginationFields,
  counts: z.object({
    all: nonNegativeCountSchema,
    invoice: nonNegativeCountSchema,
    customer: nonNegativeCountSchema,
    unmatched: nonNegativeCountSchema,
  }),
  byAsset: z.array(
    z.object({ assetContractId: z.string().min(1), amountMinor: canonicalAmountSchema }),
  ),
});

const overviewSchema = z.object({
  counts: z.object({
    customers: nonNegativeCountSchema,
    invoices: nonNegativeCountSchema,
    destinations: nonNegativeCountSchema,
    payments: nonNegativeCountSchema,
    unmatchedPayments: nonNegativeCountSchema,
    invoiceAttributedPayments: nonNegativeCountSchema,
    openInvoices: nonNegativeCountSchema,
  }),
  byAsset: invoiceTotalsSchema,
  recentPayments: z.array(paymentWithDisplaySchema),
  attentionInvoices: z.array(invoiceWithCustomerSchema),
});

const checkoutSchema = z.object({
  id: identifierSchema,
  reference: z.string().min(1),
  assetContractId: z.string().min(1),
  amountMinor: positiveAmountSchema,
  paidAmountMinor: canonicalAmountSchema,
  outstandingAmountMinor: canonicalAmountSchema,
  status: invoiceStatusSchema,
  address: z.string().min(1),
  payments: z.array(
    z.object({
      txHash: z.string().min(1),
      fromAddress: z.string().min(1),
      amountMinor: positiveAmountSchema,
      refundedAmountMinor: positiveAmountSchema.nullable(),
      ledger: nonNegativeCountSchema,
      eventLedgerClosedAt: timestampSchema,
    }),
  ),
});

const booksSchema = z.object({
  status: z.enum(['balanced', 'catching_up', 'mismatch', 'unchecked']),
  contractId: z.string().min(1),
  assetContractId: z.string().min(1),
  ledger: z.object({
    paymentsMinor: canonicalAmountSchema,
    untaggedDepositsMinor: canonicalAmountSchema,
    settledMinor: canonicalAmountSchema,
    refundedMinor: canonicalAmountSchema,
    // An API from before clawbacks were recorded leaves it out.
    clawedBackMinor: canonicalAmountSchema.default('0'),
    expectedBalanceMinor: signedAmountSchema,
  }),
  chain: z
    .object({
      balanceMinor: canonicalAmountSchema,
      lastModifiedLedger: nonNegativeCountSchema.nullable(),
      checkedAt: timestampSchema,
    })
    .nullable(),
  treasury: z
    .object({
      admin: z.string().min(1),
      settlementAddress: z.string().min(1),
      reserveMinor: canonicalAmountSchema,
      availableToSettleMinor: canonicalAmountSchema.nullable(),
    })
    .nullable(),
  differenceMinor: signedAmountSchema.nullable(),
  verifiedThroughLedger: nonNegativeCountSchema.nullable(),
  movements: z.array(
    z.object({
      eventId: z.string().min(1),
      kind: z.enum(['settlement', 'refund', 'untagged_deposit', 'clawback']),
      counterparty: z.string().min(1),
      amountMinor: positiveAmountSchema,
      txHash: z.string().min(1),
      ledger: nonNegativeCountSchema,
      eventLedgerClosedAt: timestampSchema,
    }),
  ),
});

const webhookDeliverySchema = z.object({
  id: z.string().min(1),
  eventType: z.string().min(1),
  status: z.enum(['pending', 'delivered', 'failed']),
  attempts: nonNegativeCountSchema,
  lastResponse: z.string().nullable(),
  createdAt: timestampSchema,
  deliveredAt: timestampSchema.nullable(),
});

const webhookDeliveriesSchema = z.object({
  enabled: z.boolean(),
  counts: z.object({
    pending: nonNegativeCountSchema,
    delivered: nonNegativeCountSchema,
    failed: nonNegativeCountSchema,
  }),
  items: z.array(webhookDeliverySchema),
});

const errorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    requestId: z.string().min(1),
  }),
});

export type Customer = Readonly<z.infer<typeof customerSchema>>;
export type NewInvoice = Readonly<z.infer<typeof newInvoiceSchema>>;
export type Invoice = Readonly<z.infer<typeof invoiceSchema>>;
export type InvoiceStatus = Readonly<z.infer<typeof invoiceStatusSchema>>;
export type Destination = Readonly<z.infer<typeof destinationSchema>>;
export type Payment = Readonly<z.infer<typeof paymentSchema>>;
export type PaymentWithRefund = Readonly<z.infer<typeof paymentWithRefundSchema>>;
export type OperatorStatus = Readonly<z.infer<typeof operatorStatusSchema>>;
export type CustomerSummary = Readonly<z.infer<typeof customerListItemSchema>>;
export type CustomersPage = Readonly<z.infer<typeof customersPageSchema>>;
export type InvoicesPage = Readonly<z.infer<typeof invoicesPageSchema>>;
export type DestinationWithDisplay = Readonly<z.infer<typeof destinationWithDisplaySchema>>;
export type DestinationsPage = Readonly<z.infer<typeof destinationsPageSchema>>;
export type PaymentsPage = Readonly<z.infer<typeof paymentsPageSchema>>;
export type Overview = Readonly<z.infer<typeof overviewSchema>>;

export type Checkout = Readonly<z.infer<typeof checkoutSchema>>;
export type Books = Readonly<z.infer<typeof booksSchema>>;
export type BooksMovement = Books['movements'][number];
export type WebhookDelivery = Readonly<z.infer<typeof webhookDeliverySchema>>;
export type WebhookDeliveries = Readonly<z.infer<typeof webhookDeliveriesSchema>>;

export type ApiClientErrorKind = 'http' | 'network' | 'timeout' | 'invalid_response';

export class ApiClientError extends Error {
  readonly kind: ApiClientErrorKind;
  readonly status: number | null;
  readonly code: string | null;
  /** Finds the matching line in the API's log. */
  readonly requestId: string | null;

  constructor(
    kind: ApiClientErrorKind,
    message: string,
    status: number | null,
    code: string | null,
    requestId: string | null = null,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.kind = kind;
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

export function isApiClientError(error: unknown): error is ApiClientError {
  return error instanceof ApiClientError;
}

const SAFE_CODE_MESSAGES: Readonly<Record<string, string>> = {
  unauthorized: 'The operator API rejected the server credentials.',
  validation_error: 'Check the submitted values and try again.',
  customer_exists: 'A customer with that external reference already exists.',
  invoice_exists: 'An invoice with that reference already exists.',
  customer_not_found: 'That customer could not be found.',
  invoice_not_found: 'That invoice could not be found.',
  destination_not_found: 'That address could not be found.',
  asset_not_accepted: 'The API does not accept that asset.',
  customer_invoice_mismatch: 'The selected customer does not own the selected invoice.',
  destination_allocation_failed: 'A new address could not be issued. Try again.',
  webhook_not_found: 'That delivery could not be found.',
  webhook_not_failed: 'That delivery is already being sent.',
  webhooks_disabled: 'Webhooks are not configured on the API.',
  checkout_unavailable: 'This invoice has no payment address yet.',
  not_found: 'That record could not be found.',
  rate_limited: 'Too many requests. Wait a moment and try again.',
};

export function apiErrorMessage(code: string | null, status: number | null): string {
  if (code !== null && SAFE_CODE_MESSAGES[code]) {
    return SAFE_CODE_MESSAGES[code] as string;
  }
  if (status === 404) {
    return 'That record could not be found.';
  }
  if (status !== null && status >= 500) {
    return 'The MuxLedger API encountered an error. Try again shortly.';
  }
  return 'The request could not be completed. Check the values and try again.';
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ApiClientOptions {
  readonly baseUrl: string;
  readonly token: string;
  readonly fetchImpl?: FetchLike;
  readonly timeoutMs?: number;
  /** Called with every failed request, before the caller sees the error. */
  readonly onFailure?: (error: ApiClientError, request: { readonly method: string }) => void;
}

export interface DestinationFilters {
  readonly customerId?: string | undefined;
  readonly invoiceId?: string | undefined;
}

export interface PaymentQuery {
  readonly invoiceId?: string | undefined;
  readonly customerId?: string | undefined;
  readonly destinationId?: string | undefined;
  readonly unmatched?: boolean | undefined;
  readonly limit?: number | undefined;
  readonly offset?: number | undefined;
}

export interface ConsoleListQuery {
  readonly q?: string | undefined;
  readonly limit?: number | undefined;
  readonly offset?: number | undefined;
}

export interface ConsoleRecordQuery extends ConsoleListQuery {
  readonly customerId?: string | undefined;
}

export interface ConsoleInvoiceQuery extends ConsoleRecordQuery {
  readonly status?: InvoiceStatus | undefined;
}

export interface ConsolePaymentQuery extends ConsoleRecordQuery {
  readonly attribution?: 'invoice' | 'customer' | 'unmatched' | undefined;
}

export interface WebhookDeliveryQuery {
  readonly status?: WebhookDelivery['status'] | undefined;
  readonly limit?: number | undefined;
}

export interface CreateCustomerInput {
  readonly name: string;
  readonly externalRef?: string | null | undefined;
}

export interface CreateInvoiceInput {
  readonly customerId: string;
  readonly reference: string;
  readonly amountMinor: string;
  /** Left out, the invoice is in the main asset. */
  readonly assetContractId?: string | undefined;
}

export interface CreateDestinationInput {
  readonly customerId?: string | undefined;
  readonly invoiceId?: string | undefined;
}

export interface ApiClient {
  getCustomers(): Promise<Customer[]>;
  getCustomer(id: string): Promise<Customer>;
  getCustomerSummary(id: string): Promise<CustomerSummary>;
  getInvoice(id: string): Promise<Invoice>;
  getDestinations(filters?: DestinationFilters): Promise<Destination[]>;
  getDestination(id: string): Promise<Destination>;
  getPayments(query?: PaymentQuery): Promise<PaymentWithRefund[]>;
  getStatus(): Promise<OperatorStatus>;
  getOverview(): Promise<Overview>;
  getCustomersPage(query?: ConsoleListQuery): Promise<CustomersPage>;
  getInvoicesPage(query?: ConsoleInvoiceQuery): Promise<InvoicesPage>;
  getDestinationsPage(query?: ConsoleRecordQuery): Promise<DestinationsPage>;
  getPaymentsPage(query?: ConsolePaymentQuery): Promise<PaymentsPage>;
  /** Every match instead of one page. `total` is larger than `items` if the API cut it off. */
  exportInvoices(query: Omit<ConsoleInvoiceQuery, 'limit' | 'offset'>): Promise<InvoicesPage>;
  exportPayments(query: Omit<ConsolePaymentQuery, 'limit' | 'offset'>): Promise<PaymentsPage>;
  getCheckout(invoiceId: string): Promise<Checkout>;
  /** The books of one asset, or of the main one. */
  getBooks(assetContractId?: string): Promise<Books>;
  getWebhookDeliveries(query?: WebhookDeliveryQuery): Promise<WebhookDeliveries>;
  retryWebhookDelivery(id: string): Promise<WebhookDelivery>;
  createCustomer(input: CreateCustomerInput): Promise<Customer>;
  /** Issues the invoice's payment address in the same step. */
  createInvoice(input: CreateInvoiceInput): Promise<NewInvoice>;
  createDestination(input: CreateDestinationInput): Promise<Destination>;
}

/**
 * Server-side client for the MuxLedger `/v1` API. API responses are treated as
 * untrusted input: unknown shapes are rejected, error bodies are never surfaced
 * raw, and the bearer token stays in the `Authorization` header on the server.
 */
export function createApiClient({
  baseUrl,
  token,
  fetchImpl = fetch,
  timeoutMs = 8000,
  onFailure,
}: ApiClientOptions): ApiClient {
  const normalizedBaseUrl = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;

  async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    options: { readonly method?: 'GET' | 'POST'; readonly body?: unknown } = {},
  ): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const headers: Record<string, string> = {
      accept: 'application/json',
      authorization: `Bearer ${token}`,
    };
    const init: RequestInit = {
      method: options.method ?? 'GET',
      headers,
      cache: 'no-store',
      signal: controller.signal,
    };
    if (options.body !== undefined) {
      headers['content-type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }

    const timeoutError = () =>
      new ApiClientError(
        'timeout',
        'The MuxLedger API took too long to respond. Try again.',
        null,
        null,
      );

    try {
      let response: Response;
      try {
        response = await fetchImpl(`${normalizedBaseUrl}${path}`, init);
      } catch (error) {
        if (isAbortError(error) || controller.signal.aborted) {
          throw timeoutError();
        }
        throw new ApiClientError(
          'network',
          'The MuxLedger API could not be reached. Try again shortly.',
          null,
          null,
        );
      }

      if (!response.ok) {
        let code: string | null = null;
        const requestId = response.headers.get('x-request-id');
        try {
          const parsed = errorEnvelopeSchema.safeParse(await response.json());
          if (parsed.success) {
            code = parsed.data.error.code;
          }
        } catch (error) {
          if (controller.signal.aborted || isAbortError(error)) {
            throw timeoutError();
          }
          code = null;
        }
        throw new ApiClientError(
          'http',
          apiErrorMessage(code, response.status),
          response.status,
          code,
          requestId,
        );
      }

      let body: unknown;
      try {
        body = await response.json();
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) {
          throw timeoutError();
        }
        throw new ApiClientError(
          'invalid_response',
          'The MuxLedger API returned an unexpected response.',
          response.status,
          null,
        );
      }

      const parsed = schema.safeParse(body);
      if (!parsed.success) {
        throw new ApiClientError(
          'invalid_response',
          'The MuxLedger API returned an unexpected response.',
          response.status,
          null,
        );
      }

      return parsed.data;
    } catch (error) {
      if (isApiClientError(error)) {
        onFailure?.(error, { method: options.method ?? 'GET' });
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  function buildQuery(params: Record<string, string | number | boolean | undefined>): string {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) {
        search.set(key, String(value));
      }
    }
    const query = search.toString();
    return query.length > 0 ? `?${query}` : '';
  }

  return {
    getCustomers: () => request('/v1/customers', z.array(customerSchema)),
    getCustomer: (id) => request(`/v1/customers/${encodeURIComponent(id)}`, customerSchema),
    getCustomerSummary: (id) =>
      request(`/v1/operator/customers/${encodeURIComponent(id)}`, customerListItemSchema),
    getInvoice: (id) => request(`/v1/invoices/${encodeURIComponent(id)}`, invoiceSchema),
    getDestinations: (filters = {}) =>
      request(
        `/v1/destinations${buildQuery({
          customerId: filters.customerId,
          invoiceId: filters.invoiceId,
        })}`,
        z.array(destinationSchema),
      ),
    getDestination: (id) =>
      request(`/v1/destinations/${encodeURIComponent(id)}`, destinationSchema),
    getPayments: (query = {}) =>
      request(
        `/v1/payments${buildQuery({
          invoiceId: query.invoiceId,
          customerId: query.customerId,
          destinationId: query.destinationId,
          unmatched: query.unmatched,
          limit: query.limit,
          offset: query.offset,
        })}`,
        z.array(paymentWithRefundSchema),
      ),
    getStatus: () => request('/v1/status', operatorStatusSchema),
    getOverview: () => request('/v1/operator/overview', overviewSchema),
    getCustomersPage: (query = {}) =>
      request(
        `/v1/operator/customers${buildQuery({
          q: query.q,
          limit: query.limit,
          offset: query.offset,
        })}`,
        customersPageSchema,
      ),
    getInvoicesPage: (query = {}) =>
      request(
        `/v1/operator/invoices${buildQuery({
          q: query.q,
          customerId: query.customerId,
          status: query.status,
          limit: query.limit,
          offset: query.offset,
        })}`,
        invoicesPageSchema,
      ),
    getDestinationsPage: (query = {}) =>
      request(
        `/v1/operator/destinations${buildQuery({
          q: query.q,
          customerId: query.customerId,
          limit: query.limit,
          offset: query.offset,
        })}`,
        destinationsPageSchema,
      ),
    getPaymentsPage: (query = {}) =>
      request(
        `/v1/operator/payments${buildQuery({
          q: query.q,
          customerId: query.customerId,
          attribution: query.attribution,
          limit: query.limit,
          offset: query.offset,
        })}`,
        paymentsPageSchema,
      ),
    exportInvoices: ({ q, customerId, status }) =>
      request(
        `/v1/operator/invoices/export${buildQuery({ q, customerId, status })}`,
        invoicesPageSchema,
      ),
    exportPayments: ({ q, customerId, attribution }) =>
      request(
        `/v1/operator/payments/export${buildQuery({ q, customerId, attribution })}`,
        paymentsPageSchema,
      ),
    getCheckout: (invoiceId) =>
      request(`/v1/checkout/${encodeURIComponent(invoiceId)}`, checkoutSchema),
    getBooks: (assetContractId) =>
      request(`/v1/books${buildQuery({ assetContractId })}`, booksSchema),
    getWebhookDeliveries: (query = {}) =>
      request(
        `/v1/webhooks/deliveries${buildQuery({ status: query.status, limit: query.limit })}`,
        webhookDeliveriesSchema,
      ),
    retryWebhookDelivery: (id) =>
      request(`/v1/webhooks/deliveries/${encodeURIComponent(id)}/retry`, webhookDeliverySchema, {
        method: 'POST',
      }),
    createCustomer: (input) =>
      request('/v1/customers', customerSchema, { method: 'POST', body: input }),
    createInvoice: (input) =>
      request('/v1/invoices', newInvoiceSchema, {
        method: 'POST',
        body: { ...input, issueAddress: true },
      }),
    createDestination: (input) =>
      request('/v1/destinations', destinationSchema, { method: 'POST', body: input }),
  };
}
