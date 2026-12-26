import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  GRAIN_COUNTS,
  GRAIN_EXITS,
  OWN_ADDRESSES,
  REPLAY,
  SHARED_ADDRESS,
} from '../src/lib/replay.js';

interface DemoData {
  readonly customers: readonly { id: string; name: string }[];
  readonly invoices: readonly {
    id: string;
    customerId: string;
    reference: string;
    amountMinor: string;
  }[];
  readonly destinations: readonly { id: string; address: string; invoiceId: string | null }[];
  readonly chainPayments: readonly {
    destinationId: string | null;
    amountMinor: string;
    txHash: string;
    ledger: number;
    eventLedgerClosedAt: string;
    fromAddress: string;
  }[];
  readonly refunds: readonly { txHash: string; amountMinor: string; toAddress: string }[];
  readonly treasuryMovements: readonly { txHash: string; amountMinor: string }[];
}

const demo = JSON.parse(
  readFileSync(new URL('../../api/src/db/demo-data.json', import.meta.url), 'utf8'),
) as DemoData;

describe('the landing page replay', () => {
  it('shows every payment of its ledger exactly as it was recorded', () => {
    const recorded = demo.chainPayments
      .filter(({ ledger }) => ledger === REPLAY.ledger)
      .map((payment) => {
        const destination = demo.destinations.find(({ id }) => id === payment.destinationId);
        const invoice = demo.invoices.find(({ id }) => id === destination?.invoiceId);
        const customer = demo.customers.find(({ id }) => id === invoice?.customerId);
        expect(payment.eventLedgerClosedAt).toBe(REPLAY.closedAt);
        return {
          reference: invoice?.reference,
          customer: customer?.name,
          address: destination?.address,
          amountMinor: invoice?.amountMinor,
          paidMinor: payment.amountMinor,
          txHash: payment.txHash,
        };
      })
      .sort((a, b) => String(a.reference).localeCompare(String(b.reference)));
    expect(REPLAY.invoices).toEqual(recorded);
  });

  it('draws exactly one grain for each 0.01 XLM', () => {
    expect(GRAIN_COUNTS.map((count) => (BigInt(count) * 100_000n).toString())).toEqual(
      REPLAY.invoices.map(({ paidMinor }) => paidMinor),
    );
  });

  it('starts with an empty treasury, so the payments are its whole balance', () => {
    const first = Math.min(...demo.chainPayments.map(({ ledger }) => ledger));
    expect(first).toBe(REPLAY.ledger);
  });

  it('sends the money out as it really left', () => {
    const [refund] = demo.refunds;
    expect(REPLAY.refund).toEqual({ amountMinor: refund?.amountMinor, txHash: refund?.txHash });
    const overpaid = REPLAY.invoices[GRAIN_EXITS.refundedInvoice];
    const payment = demo.chainPayments.find(({ txHash }) => txHash === overpaid?.txHash);
    expect(refund?.toAddress).toBe(payment?.fromAddress);
    expect(
      demo.treasuryMovements.map(({ amountMinor, txHash }) => ({ amountMinor, txHash })),
    ).toEqual([REPLAY.refund, REPLAY.settlement]);
  });

  it('accounts for every grain that leaves or stays', () => {
    const received = GRAIN_COUNTS.reduce((sum, count) => sum + count, 0);
    expect(GRAIN_EXITS.settled + GRAIN_EXITS.refunded + GRAIN_EXITS.kept).toBe(received);
  });

  it('splits each address where the invoice part starts', () => {
    expect(OWN_ADDRESSES.map((own) => SHARED_ADDRESS + own)).toEqual(
      REPLAY.invoices.map(({ address }) => address),
    );
  });
});
