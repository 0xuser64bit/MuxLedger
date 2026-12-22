import { and, eq } from 'drizzle-orm';

import type { DatabaseClient, DrizzleDatabase } from './client.js';
import { chainPayments, customers, destinations, invoices } from './schema.js';

/** Public deployed testnet pooled contract used by the live demo. */
export const DEMO_CONTRACT_ID = 'CANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY77BAW';

/** Native XLM Stellar Asset Contract on testnet. */
export const DEMO_ASSET_CONTRACT_ID = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

const DEMO_FROM_ADDRESS = 'GD66IDID76GFI3D7E3KQ4IKSZGA3YFQ764NGW4ULMN3JCM3RO4MPONIG';
const DEMO_INGESTED_AT = '2026-12-16T14:05:00.000Z';

interface DemoCustomerDefinition {
  readonly id: string;
  readonly name: string;
  readonly externalRef: string;
  readonly createdAt: string;
}

interface DemoInvoiceDefinition {
  readonly id: string;
  readonly customerKey: string;
  readonly reference: string;
  readonly amountMinor: string;
  readonly createdAt: string;
}

interface DemoDestinationDefinition {
  readonly id: string;
  readonly customerKey: string;
  readonly invoiceKey?: string;
  readonly muxedId: string;
  readonly address: string;
  readonly createdAt: string;
}

interface DemoPaymentDefinition {
  readonly eventId: string;
  readonly muxedId: string;
  readonly amountMinor: string;
  readonly txHash: string;
  readonly ledger: number;
  readonly transactionIndex: number;
  readonly eventLedgerClosedAt: string;
  readonly destinationKey?: string;
  readonly ingestedAt?: string;
}

const DEMO_CUSTOMERS: readonly DemoCustomerDefinition[] = [
  {
    id: 'c0000001-0000-4000-8000-000000000001',
    name: 'Northstar Studio',
    externalRef: 'CRM-1042',
    createdAt: '2026-12-16T13:50:00.000Z',
  },
  {
    id: 'c0000002-0000-4000-8000-000000000002',
    name: 'Acme Logistics',
    externalRef: 'CRM-1043',
    createdAt: '2026-12-16T13:51:00.000Z',
  },
  {
    id: 'c0000003-0000-4000-8000-000000000003',
    name: 'Zoë & Fils — Œuvres d’Art',
    externalRef: 'CRM-1044',
    createdAt: '2026-12-16T13:52:00.000Z',
  },
];

const DEMO_INVOICES: readonly DemoInvoiceDefinition[] = [
  {
    id: '10000001-0000-4000-8000-000000000001',
    customerKey: 'c0000001-0000-4000-8000-000000000001',
    reference: 'INV-2026-014',
    amountMinor: '100000000',
    createdAt: '2026-12-16T13:55:00.000Z',
  },
  {
    id: '10000002-0000-4000-8000-000000000002',
    customerKey: 'c0000002-0000-4000-8000-000000000002',
    reference: 'INV-2026-015',
    amountMinor: '80000000',
    createdAt: '2026-12-16T13:56:00.000Z',
  },
  {
    id: '10000003-0000-4000-8000-000000000003',
    customerKey: 'c0000003-0000-4000-8000-000000000003',
    reference: 'INV-2026-016',
    amountMinor: '10000000',
    createdAt: '2026-12-16T13:57:00.000Z',
  },
  {
    id: '10000004-0000-4000-8000-000000000004',
    customerKey: 'c0000001-0000-4000-8000-000000000001',
    reference: 'INV-2026-017',
    amountMinor: '50000000',
    createdAt: '2026-12-16T13:58:00.000Z',
  },
  {
    id: '10000005-0000-4000-8000-000000000005',
    customerKey: 'c0000002-0000-4000-8000-000000000002',
    reference: 'INV-2026-018',
    amountMinor: '20000000',
    createdAt: '2026-12-16T13:59:00.000Z',
  },
];

const DEMO_DESTINATIONS: readonly DemoDestinationDefinition[] = [
  {
    id: 'd0000001-0000-4000-8000-000000000001',
    customerKey: 'c0000001-0000-4000-8000-000000000001',
    invoiceKey: '10000001-0000-4000-8000-000000000001',
    muxedId: '14111546266533428458',
    address: 'WANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY77Q6WJCIDANX45J6HC',
    createdAt: '2026-12-16T14:00:10.000Z',
  },
  {
    id: 'd0000002-0000-4000-8000-000000000002',
    customerKey: 'c0000001-0000-4000-8000-000000000001',
    invoiceKey: '10000001-0000-4000-8000-000000000001',
    muxedId: '1189155750709401656',
    address: 'WANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY76EEAXLNNPJMYHANVC',
    createdAt: '2026-12-16T14:00:20.000Z',
  },
  {
    id: 'd0000003-0000-4000-8000-000000000003',
    customerKey: 'c0000002-0000-4000-8000-000000000002',
    invoiceKey: '10000002-0000-4000-8000-000000000002',
    muxedId: '9725008546655809244',
    address: 'WANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY77BXWFO7XKDVO3TCN2',
    createdAt: '2026-12-16T14:00:30.000Z',
  },
  {
    id: 'd0000004-0000-4000-8000-000000000004',
    customerKey: 'c0000003-0000-4000-8000-000000000003',
    invoiceKey: '10000003-0000-4000-8000-000000000003',
    muxedId: '18337110980874880448',
    address: 'WANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY777T2QFEG35SFYBFH4',
    createdAt: '2026-12-16T14:00:40.000Z',
  },
  {
    id: 'd0000005-0000-4000-8000-000000000005',
    customerKey: 'c0000002-0000-4000-8000-000000000002',
    muxedId: '12539515042218450865',
    address: 'WANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY77LQFJZ7GGGI7WFTKA',
    createdAt: '2026-12-16T14:00:50.000Z',
  },
  {
    id: 'd0000006-0000-4000-8000-000000000006',
    customerKey: 'c0000001-0000-4000-8000-000000000001',
    invoiceKey: '10000004-0000-4000-8000-000000000004',
    muxedId: '4742371938176458548',
    address: 'WANKXLP3PULIC7SXF5QD6ANZZOVCW2LM6ADK6UQSEZFMWRRGMBY76QOQJITM7SO7GRBTO',
    createdAt: '2026-12-22T17:08:19.245Z',
  },
];

const DEMO_PAYMENTS: readonly DemoPaymentDefinition[] = [
  {
    eventId: '0026977574349508608-0000000000',
    muxedId: '14111546266533428458',
    amountMinor: '50000000',
    txHash: '9d8094a0a41823f2f120524d0681995b988f49c341b5a1082376320e6d5a2afb',
    ledger: 6281206,
    transactionIndex: 17,
    eventLedgerClosedAt: '2026-12-16T14:01:24Z',
    destinationKey: 'd0000001-0000-4000-8000-000000000001',
  },
  {
    eventId: '0026977716083441664-0000000000',
    muxedId: '9725008546655809244',
    amountMinor: '80000000',
    txHash: '4456b1321332a5eeecb7efb93cde5a5dcf060ef924a5dd34c91f7ac00fdacf57',
    ledger: 6281239,
    transactionIndex: 20,
    eventLedgerClosedAt: '2026-12-16T14:04:09Z',
    destinationKey: 'd0000003-0000-4000-8000-000000000003',
  },
  {
    eventId: '0026977724673368064-0000000000',
    muxedId: '1189155750709401656',
    amountMinor: '40000000',
    txHash: '3737c952664d129ec5009c501f60a48bf696ee70827b55fe1cbdea20195b4c65',
    ledger: 6281241,
    transactionIndex: 18,
    eventLedgerClosedAt: '2026-12-16T14:04:19Z',
    destinationKey: 'd0000002-0000-4000-8000-000000000002',
  },
  {
    eventId: '0026977728968343552-0000000000',
    muxedId: '18337110980874880448',
    amountMinor: '90000000',
    txHash: '67b73fe3eed577496378c2e4520d4a7e675f233f9ae6d3ef10e442d7b5ec4042',
    ledger: 6281242,
    transactionIndex: 20,
    eventLedgerClosedAt: '2026-12-16T14:04:24Z',
    destinationKey: 'd0000004-0000-4000-8000-000000000004',
  },
  {
    eventId: '0026977737558298624-0000000000',
    muxedId: '12539515042218450865',
    amountMinor: '12500000',
    txHash: 'fd7b750a98803bef5599674734cb55b19422f9f6b9a76fb03c5f2d9c3f0c9b42',
    ledger: 6281244,
    transactionIndex: 25,
    eventLedgerClosedAt: '2026-12-16T14:04:34Z',
    destinationKey: 'd0000005-0000-4000-8000-000000000005',
  },
  {
    eventId: '0026977746148196352-0000000000',
    muxedId: '424242',
    amountMinor: '7500000',
    txHash: '13da5ccee73ace03af2894c100ba2489f91689843f0308a77406bb657f680bb4',
    ledger: 6281246,
    transactionIndex: 16,
    eventLedgerClosedAt: '2026-12-16T14:04:44Z',
  },
  {
    eventId: '0027432518760329216-0000000000',
    muxedId: '4742371938176458548',
    amountMinor: '25000000',
    txHash: 'df07f090b72e7596cd2f83423db2586026e4362b419f2a3ccd653ff1e09d5859',
    ledger: 6387131,
    transactionIndex: 15,
    eventLedgerClosedAt: '2026-12-22T17:08:32Z',
    destinationKey: 'd0000006-0000-4000-8000-000000000006',
    ingestedAt: '2026-12-22T17:08:39.150Z',
  },
];

export interface DemoSeedSummary {
  readonly inserted: {
    readonly customers: number;
    readonly invoices: number;
    readonly destinations: number;
    readonly payments: number;
  };
  readonly totals: {
    readonly customers: number;
    readonly invoices: number;
    readonly destinations: number;
    readonly payments: number;
  };
}

function countRows(
  db: DrizzleDatabase,
  table: typeof customers | typeof invoices | typeof destinations | typeof chainPayments,
): number {
  const rows = db.select().from(table).all();
  return rows.length;
}

/**
 * Replays a small, coherent demo workspace derived from six real testnet
 * CAP-84 SAC transfers. This is a local UI fixture only: it inserts records
 * directly (no RPC calls, no signing, no custody) and is idempotent.
 */
export function seedDemoData(database: DatabaseClient): DemoSeedSummary {
  const db = database.db;

  try {
    db.select({ id: customers.id }).from(customers).limit(1).get();
  } catch {
    throw new Error('Database schema is missing. Run `pnpm db:migrate` before seeding.');
  }

  const inserted = db.transaction((tx) => {
    let insertedCustomers = 0;
    let insertedInvoices = 0;
    let insertedDestinations = 0;
    let insertedPayments = 0;

    for (const customer of DEMO_CUSTOMERS) {
      const result = tx
        .insert(customers)
        .values({
          id: customer.id,
          name: customer.name,
          externalRef: customer.externalRef,
          createdAt: customer.createdAt,
        })
        .onConflictDoNothing()
        .run();
      insertedCustomers += result.changes;
    }

    for (const invoice of DEMO_INVOICES) {
      const result = tx
        .insert(invoices)
        .values({
          id: invoice.id,
          customerId: invoice.customerKey,
          reference: invoice.reference,
          assetContractId: DEMO_ASSET_CONTRACT_ID,
          amountMinor: invoice.amountMinor,
          createdAt: invoice.createdAt,
        })
        .onConflictDoNothing()
        .run();
      insertedInvoices += result.changes;
    }

    for (const destination of DEMO_DESTINATIONS) {
      const result = tx
        .insert(destinations)
        .values({
          id: destination.id,
          contractId: DEMO_CONTRACT_ID,
          muxedId: destination.muxedId,
          address: destination.address,
          customerId: destination.customerKey,
          invoiceId: destination.invoiceKey ?? null,
          createdAt: destination.createdAt,
        })
        .onConflictDoNothing()
        .run();
      insertedDestinations += result.changes;
    }

    for (const payment of DEMO_PAYMENTS) {
      let destinationId: string | null = null;
      if (payment.destinationKey !== undefined) {
        const destination = tx
          .select({ id: destinations.id })
          .from(destinations)
          .where(
            and(
              eq(destinations.contractId, DEMO_CONTRACT_ID),
              eq(destinations.muxedId, payment.muxedId),
            ),
          )
          .get();
        destinationId = destination?.id ?? null;
      }

      const result = tx
        .insert(chainPayments)
        .values({
          eventId: payment.eventId,
          contractId: DEMO_CONTRACT_ID,
          assetContractId: DEMO_ASSET_CONTRACT_ID,
          muxedId: payment.muxedId,
          destinationId,
          fromAddress: DEMO_FROM_ADDRESS,
          amountMinor: payment.amountMinor,
          txHash: payment.txHash,
          ledger: payment.ledger,
          transactionIndex: payment.transactionIndex,
          operationIndex: 0,
          eventLedgerClosedAt: payment.eventLedgerClosedAt,
          ingestedAt: payment.ingestedAt ?? DEMO_INGESTED_AT,
        })
        .onConflictDoNothing()
        .run();
      insertedPayments += result.changes;
    }

    return {
      customers: insertedCustomers,
      invoices: insertedInvoices,
      destinations: insertedDestinations,
      payments: insertedPayments,
    };
  });

  return {
    inserted,
    totals: {
      customers: countRows(db, customers),
      invoices: countRows(db, invoices),
      destinations: countRows(db, destinations),
      payments: countRows(db, chainPayments),
    },
  };
}
