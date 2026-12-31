import { describe, expect, it } from 'vitest';

import type { OperatorStatus, Payment } from '../src/lib/api-client.js';
import {
  CONSOLE_PAGE_SIZE,
  buildPageHref,
  buildQueryString,
  invoiceSummary,
  pageRangeLabel,
  paginationItems,
  parsePageParam,
  paymentAttribution,
  pluralize,
  sortPaymentsNewest,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
  summarizeIngestion,
  totalPagesFor,
} from '../src/lib/console.js';

const BASE_STATUS: OperatorStatus = {
  network: 'testnet',
  contractId: 'CANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY77BAW',
  assetContractId: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
  rpcUrl: 'https://soroban-testnet.stellar.org',
  ingestion: {
    enabled: true,
    pollIntervalMs: 5000,
    confirmationLag: 1,
    streams: [
      {
        assetContractId: 'XLM',
        streamKey: 'testnet:XLM:contract',
        cursor: {
          nextLedger: 100,
          updatedAt: '2026-12-16T12:00:00.000Z',
          lastPolledAt: '2026-12-16T12:00:00.000Z',
          lastStatus: 'processed',
          lastErrorCode: null,
          latestLedger: 100,
          oldestLedger: 50,
        },
      },
    ],
  },
};

type Cursor = OperatorStatus['ingestion']['streams'][number]['cursor'];

/** One stream for each cursor. */
function statusWith(...cursors: readonly Cursor[]): OperatorStatus {
  const streams = cursors.map((cursor, index) => ({
    assetContractId: `asset-${index}`,
    streamKey: `testnet:asset-${index}:contract`,
    cursor,
  }));
  return { ...BASE_STATUS, ingestion: { ...BASE_STATUS.ingestion, streams } };
}

const NOW = Date.parse('2026-12-16T12:00:05.000Z');

function makePayment(overrides: Partial<Payment> = {}): Payment {
  return {
    eventId: 'event-1',
    contractId: 'C1',
    assetContractId: 'A1',
    muxedId: '7',
    destinationId: '00000000-0000-4000-8000-000000000003',
    invoiceId: '00000000-0000-4000-8000-000000000002',
    customerId: '00000000-0000-4000-8000-000000000001',
    fromAddress: 'GABC',
    amountMinor: '100',
    txHash: 'tx-1',
    ledger: 100,
    transactionIndex: 0,
    operationIndex: 0,
    eventLedgerClosedAt: '2026-12-16T12:00:00Z',
    ingestedAt: '2026-12-16T12:00:00.000Z',
    ...overrides,
  };
}

describe('summarizeIngestion', () => {
  it('reports disabled, awaiting, healthy, stale, and failed states honestly', () => {
    expect(
      summarizeIngestion(
        { ...BASE_STATUS, ingestion: { ...BASE_STATUS.ingestion, enabled: false } },
        NOW,
      ),
    ).toMatchObject({ tone: 'neutral', label: 'Ingestion disabled', stale: false });

    expect(summarizeIngestion(statusWith(null), NOW)).toMatchObject({
      tone: 'warn',
      label: 'Awaiting worker report',
      stale: true,
    });

    expect(summarizeIngestion(BASE_STATUS, NOW)).toMatchObject({
      tone: 'ok',
      label: 'Listening on testnet',
      stale: false,
    });

    const stale = summarizeIngestion(BASE_STATUS, Date.parse('2026-12-16T12:01:00.000Z'));
    expect(stale).toMatchObject({ tone: 'warn', label: 'Worker may be offline', stale: true });

    const cursor = BASE_STATUS.ingestion.streams[0]?.cursor;
    if (!cursor) throw new Error('fixture cursor missing');
    expect(
      summarizeIngestion(statusWith({ ...cursor, lastStatus: null, lastPolledAt: null }), NOW),
    ).toMatchObject({ tone: 'warn', label: 'Awaiting first poll', stale: true });

    const failed = summarizeIngestion(
      statusWith({
        ...cursor,
        lastStatus: 'failed',
        lastErrorCode: 'INGESTION_RETENTION_GAP',
      }),
      NOW,
    );
    expect(failed).toMatchObject({
      tone: 'danger',
      label: 'Ingestion halted on error',
      stale: false,
    });
    expect(failed.detail).toContain('INGESTION_RETENTION_GAP');
    expect(failed.detail).toContain('100');

    const failedBeforeCursor = summarizeIngestion(
      statusWith({
        ...cursor,
        nextLedger: null,
        lastStatus: 'failed',
        lastErrorCode: 'STELLAR_RPC_ERROR',
        latestLedger: null,
        oldestLedger: null,
      }),
      NOW,
    );
    expect(failedBeforeCursor).toMatchObject({
      tone: 'danger',
      label: 'Ingestion halted on error',
    });
    expect(failedBeforeCursor.detail).toContain('STELLAR_RPC_ERROR');
    expect(failedBeforeCursor.detail).toContain('not been initialized');
  });

  it('reports the reader that is worst off, whichever asset it reads', () => {
    const cursor = BASE_STATUS.ingestion.streams[0]?.cursor;
    if (!cursor) throw new Error('fixture cursor missing');
    const failed = { ...cursor, lastStatus: 'failed' as const, lastErrorCode: 'STELLAR_RPC_ERROR' };
    const late = { ...cursor, lastPolledAt: '2026-12-16T11:00:00.000Z' };

    expect(summarizeIngestion(statusWith(cursor, cursor), NOW).tone).toBe('ok');
    expect(summarizeIngestion(statusWith(cursor, late), NOW)).toMatchObject({
      label: 'Worker may be offline',
      stream: { assetContractId: 'asset-1' },
    });
    expect(summarizeIngestion(statusWith(late, cursor, failed), NOW)).toMatchObject({
      label: 'Ingestion halted on error',
      stream: { assetContractId: 'asset-2' },
    });
  });

  it('uses the configured poll interval to decide staleness', () => {
    const status: OperatorStatus = {
      ...BASE_STATUS,
      ingestion: { ...BASE_STATUS.ingestion, pollIntervalMs: 60_000 },
    };
    expect(summarizeIngestion(status, Date.parse('2026-12-16T12:00:50.000Z')).stale).toBe(false);
    expect(summarizeIngestion(status, Date.parse('2026-12-16T12:03:01.000Z')).stale).toBe(true);
  });
});

describe('payment and sorting helpers', () => {
  it('classifies payment attribution', () => {
    expect(paymentAttribution(makePayment())).toBe('invoice');
    expect(paymentAttribution(makePayment({ invoiceId: null }))).toBe('customer');
    expect(
      paymentAttribution(makePayment({ destinationId: null, invoiceId: null, customerId: null })),
    ).toBe('unmatched');
  });

  it('sorts payments newest first by ledger, transaction, operation, event', () => {
    const older = makePayment({ eventId: 'a', ledger: 100, transactionIndex: 1 });
    const newer = makePayment({ eventId: 'b', ledger: 101, transactionIndex: 0 });
    const sameLedger = makePayment({ eventId: 'c', ledger: 100, transactionIndex: 2 });
    expect(
      sortPaymentsNewest([older, newer, sameLedger]).map((payment) => payment.eventId),
    ).toEqual(['b', 'c', 'a']);
  });

  it('builds query strings and links safely', () => {
    expect(buildQueryString({})).toBe('');
    expect(buildQueryString({ status: undefined, q: '' })).toBe('');
    expect(buildQueryString({ status: 'partial', q: 'acme co' })).toBe('?status=partial&q=acme+co');
    expect(pluralize(1, 'invoice')).toBe('1 invoice');
    expect(pluralize(2, 'invoice')).toBe('2 invoices');
    expect(pluralize(12345, 'invoice')).toBe('12,345 invoices');
    expect(stellarExpertTxUrl('abc/def')).toBe(
      'https://stellar.expert/explorer/testnet/tx/abc%2Fdef',
    );
    expect(stellarExpertContractUrl('C123')).toBe(
      'https://stellar.expert/explorer/testnet/contract/C123',
    );
  });
});

describe('pagination helpers', () => {
  it('parses page parameters conservatively', () => {
    expect(parsePageParam(undefined)).toBe(1);
    expect(parsePageParam('')).toBe(1);
    expect(parsePageParam('0')).toBe(1);
    expect(parsePageParam('-2')).toBe(1);
    expect(parsePageParam('01')).toBe(1);
    expect(parsePageParam('2')).toBe(2);
    expect(parsePageParam(['3', '4'])).toBe(3);
    expect(parsePageParam('999999')).toBe(1);
  });

  it('computes total pages and page range labels', () => {
    expect(totalPagesFor(0)).toBe(1);
    expect(totalPagesFor(1)).toBe(1);
    expect(totalPagesFor(CONSOLE_PAGE_SIZE + 1)).toBe(2);
    expect(totalPagesFor(6000)).toBe(240);
    expect(pageRangeLabel(0, 0, 0)).toBe('0');
    expect(pageRangeLabel(6000, 25, 25)).toBe('26–50');
  });

  it('builds a compact accessible page window', () => {
    expect(paginationItems(1, 1)).toEqual([]);
    expect(paginationItems(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(paginationItems(1, 10)).toEqual([1, 2, 'ellipsis', 10]);
    expect(paginationItems(4, 10)).toEqual([1, 3, 4, 5, 'ellipsis', 10]);
    expect(paginationItems(8, 10)).toEqual([1, 'ellipsis', 7, 8, 9, 10]);
    expect(paginationItems(10, 10)).toEqual([1, 'ellipsis', 9, 10]);
    expect(paginationItems(120, 240)).toEqual([1, 'ellipsis', 119, 120, 121, 'ellipsis', 240]);
  });

  it('builds page links while preserving query filters', () => {
    expect(buildPageHref('/payments', { q: 'acme', attribution: 'invoice' }, 1)).toBe(
      '/payments?q=acme&attribution=invoice',
    );
    expect(buildPageHref('/payments', { q: 'acme' }, 3)).toBe('/payments?q=acme&page=3');
    expect(buildPageHref('/invoices', {}, 2)).toBe('/invoices?page=2');
  });
});

describe('invoiceSummary', () => {
  const XLM = { code: 'XLM', decimals: 7 };
  const unpaid = { status: 'unpaid', amountMinor: '50000000', paidAmountMinor: '0' } as const;

  it('says that nothing arrived only when nothing did', () => {
    expect(invoiceSummary(unpaid, [], XLM)).toBe('Nothing has arrived yet.');
    expect(invoiceSummary(unpaid, [{ refundedAmountMinor: '50000000' }], XLM)).toBe(
      'Everything that arrived was refunded.',
    );
  });

  it('does not call a payment refunded when it arrived while the page was loading', () => {
    expect(invoiceSummary(unpaid, [{ refundedAmountMinor: null }], XLM)).toBe(
      'Nothing has arrived yet.',
    );
  });

  it('describes what an invoice has received', () => {
    const summary = (status: 'partial' | 'paid' | 'overpaid', paidAmountMinor: string) =>
      invoiceSummary({ ...unpaid, status, paidAmountMinor }, [{ refundedAmountMinor: null }], XLM);

    expect(summary('partial', '25000000')).toBe('50% of the expected amount has been received.');
    expect(summary('paid', '50000000')).toBe('The expected amount has been received in full.');
    expect(summary('overpaid', '60000000')).toBe('Received 1.00 XLM more than expected.');
  });
});
