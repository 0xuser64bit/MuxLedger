import type { DatabaseClient } from './client.js';
import data from './demo-data.json' with { type: 'json' };
import {
  chainPayments,
  customers,
  destinations,
  ingestionCursors,
  invoices,
  refunds,
  treasuryMovements,
} from './schema.js';

/** The public testnet treasury every record in the fixture belongs to. */
export const DEMO_CONTRACT_ID = 'CBF2S5NQKKEKJJ2PO64PWBHQ6HKIFEADJFN7FDALO57KJCJPSIAHZ3Y2';

/** Native XLM Stellar Asset Contract on testnet. */
export const DEMO_ASSET_CONTRACT_ID = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

/**
 * Loads what the real API and worker recorded on 23 December 2026: invoices
 * paid on testnet, one refund and one settlement. Business names are made up,
 * every transaction hash is real. Makes no RPC calls and can be run twice.
 */
export function seedDemoData(database: DatabaseClient): Record<keyof typeof data, number> {
  try {
    database.db.select({ id: customers.id }).from(customers).limit(1).get();
  } catch {
    throw new Error('Database schema is missing. Run `pnpm db:migrate` before seeding.');
  }

  return database.db.transaction((tx) => {
    const insert = {
      // Parents first, so foreign keys resolve.
      customers: tx.insert(customers).values(data.customers),
      invoices: tx.insert(invoices).values(data.invoices),
      destinations: tx.insert(destinations).values(data.destinations),
      chainPayments: tx.insert(chainPayments).values(data.chainPayments),
      treasuryMovements: tx
        .insert(treasuryMovements)
        .values(data.treasuryMovements as (typeof treasuryMovements.$inferInsert)[]),
      refunds: tx.insert(refunds).values(data.refunds),
      ingestionCursors: tx.insert(ingestionCursors).values(data.ingestionCursors),
    };
    return Object.fromEntries(
      Object.entries(insert).map(([name, query]) => [
        name,
        query.onConflictDoNothing().run().changes,
      ]),
    ) as Record<keyof typeof data, number>;
  });
}
