import { describe, expect, it } from 'vitest';

import type { OperatorStatus, Payment } from '../src/lib/api-client.js';
import {
  buildQueryString,
  invoiceIsOpen,
  paymentAttribution,
  pluralize,
  sortByCreatedAtDesc,
  sortPaymentsNewest,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
  summarizeIngestion,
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
    streamKey: 'testnet:asset:contract',
    cursor: {
      streamKey: 'testnet:asset:contract',
      nextLedger: 100,
      updatedAt: '2026-12-16T12:00:00.000Z',
      lastPolledAt: '2026-12-16T12:00:00.000Z',
      lastStatus: 'processed',
      lastErrorCode: null,
      latestLedger: 100,
      oldestLedger: 50,
    },
  },
};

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

    expect(
      summarizeIngestion(
        { ...BASE_STATUS, ingestion: { ...BASE_STATUS.ingestion, cursor: null } },
        NOW,
      ),
    ).toMatchObject({ tone: 'warn', label: 'Awaiting worker report', stale: true });

    expect(summarizeIngestion(BASE_STATUS, NOW)).toMatchObject({
      tone: 'ok',
      label: 'Listening on testnet',
      stale: false,
    });

    const stale = summarizeIngestion(BASE_STATUS, Date.parse('2026-12-16T12:01:00.000Z'));
    expect(stale).toMatchObject({ tone: 'warn', label: 'Worker may be offline', stale: true });

    const cursor = BASE_STATUS.ingestion.cursor;
    if (!cursor) throw new Error('fixture cursor missing');
    const failed = summarizeIngestion(
      {
        ...BASE_STATUS,
        ingestion: {
          ...BASE_STATUS.ingestion,
          cursor: {
            ...cursor,
            lastStatus: 'failed',
            lastErrorCode: 'INGESTION_RETENTION_GAP',
          },
        },
      },
      NOW,
    );
    expect(failed).toMatchObject({
      tone: 'danger',
      label: 'Ingestion halted on error',
      stale: false,
    });
    expect(failed.detail).toContain('INGESTION_RETENTION_GAP');
    expect(failed.detail).toContain('100');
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

  it('sorts records by createdAt descending without mutating input', () => {
    const input = [
      { id: 'a', createdAt: '2026-12-16T10:00:00.000Z' },
      { id: 'b', createdAt: '2026-12-16T12:00:00.000Z' },
    ];
    expect(sortByCreatedAtDesc(input).map((item) => item.id)).toEqual(['b', 'a']);
    expect(input.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('builds query strings and links safely', () => {
    expect(buildQueryString({})).toBe('');
    expect(buildQueryString({ status: undefined, q: '' })).toBe('');
    expect(buildQueryString({ status: 'partial', q: 'acme co' })).toBe('?status=partial&q=acme+co');
    expect(pluralize(1, 'invoice')).toBe('1 invoice');
    expect(pluralize(2, 'invoice')).toBe('2 invoices');
    expect(stellarExpertTxUrl('abc/def')).toBe(
      'https://stellar.expert/explorer/testnet/tx/abc%2Fdef',
    );
    expect(stellarExpertContractUrl('C123')).toBe(
      'https://stellar.expert/explorer/testnet/contract/C123',
    );
    expect(invoiceIsOpen('partial')).toBe(true);
    expect(invoiceIsOpen('unpaid')).toBe(true);
    expect(invoiceIsOpen('paid')).toBe(false);
    expect(invoiceIsOpen('overpaid')).toBe(false);
  });
});
