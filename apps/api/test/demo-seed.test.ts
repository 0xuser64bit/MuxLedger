import { describe, expect, it } from 'vitest';

import { seedDemoData } from '../src/db/demo-seed.js';
import { migratedTestDatabase } from './helpers.js';

describe('seedDemoData', () => {
  it('inserts a coherent demo workspace from verified testnet transfer data', () => {
    const database = migratedTestDatabase();

    const first = seedDemoData(database);
    expect(first.inserted).toEqual({
      customers: 3,
      invoices: 5,
      destinations: 6,
      payments: 7,
    });
    expect(first.totals).toEqual({
      customers: 3,
      invoices: 5,
      destinations: 6,
      payments: 7,
    });

    // 5 invoice-attributed payments, 1 customer-account payment, 1 unmatched payment.
    const attributed = database.sqlite
      .prepare(
        `SELECT COUNT(*) AS count FROM chain_payments p
         JOIN destinations d ON d.id = p.destination_id
         WHERE d.invoice_id IS NOT NULL`,
      )
      .get() as { count: number };
    const customerOnly = database.sqlite
      .prepare(
        `SELECT COUNT(*) AS count FROM chain_payments p
         JOIN destinations d ON d.id = p.destination_id
         WHERE d.invoice_id IS NULL`,
      )
      .get() as { count: number };
    const unmatched = database.sqlite
      .prepare('SELECT COUNT(*) AS count FROM chain_payments WHERE destination_id IS NULL')
      .get() as { count: number };
    expect(attributed.count).toBe(5);
    expect(customerOnly.count).toBe(1);
    expect(unmatched.count).toBe(1);

    // Re-running is idempotent and leaves totals unchanged.
    const second = seedDemoData(database);
    expect(second.inserted).toEqual({
      customers: 0,
      invoices: 0,
      destinations: 0,
      payments: 0,
    });
    expect(second.totals).toEqual(first.totals);
  });

  it('fails with a clear message when the database has not been migrated', () => {
    const database = migratedTestDatabase();
    database.sqlite.exec('DROP TABLE customers');

    expect(() => seedDemoData(database)).toThrow(/db:migrate/);
  });
});
