import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { afterEach, describe, expect, it } from 'vitest';

import { createDatabase, type DatabaseClient } from '../src/db/client.js';
import { resolveMigrationsFolder, runMigrations } from '../src/db/migrate.js';
import { customers, destinations, invoices } from '../src/db/schema.js';

const databases: DatabaseClient[] = [];
const directories: string[] = [];

function migratedDatabase(): DatabaseClient {
  const database = createDatabase({ path: ':memory:' });
  databases.push(database);
  runMigrations(database, resolveMigrationsFolder(path.join(process.cwd(), 'src', 'db')));
  return database;
}

function expectConstraintError(action: () => unknown): void {
  try {
    action();
  } catch (error) {
    expect((error as { code?: string }).code).toMatch(/^SQLITE_CONSTRAINT/);
    return;
  }
  throw new Error('Expected a SQLite constraint failure');
}

afterEach(() => {
  for (const database of databases.splice(0)) {
    database.close();
  }
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('product persistence schema', () => {
  it('stores exact strings and preserves nullable invoice association', () => {
    const database = migratedDatabase();
    const createdAt = '2026-12-16T00:00:00.000Z';
    const maxAmount = '170141183460469231731687303715884105727';

    database.db
      .insert(customers)
      .values({ id: 'cust-1', name: 'Acme', externalRef: 'acme-1', createdAt })
      .run();
    database.db
      .insert(invoices)
      .values({
        id: 'inv-1',
        customerId: 'cust-1',
        reference: 'INV-001',
        assetContractId: 'asset-sac-1',
        amountMinor: maxAmount,
        createdAt,
      })
      .run();
    database.db
      .insert(destinations)
      .values([
        {
          id: 'dest-invoice',
          contractId: 'contract-1',
          muxedId: '7',
          address: 'W-invoice',
          customerId: 'cust-1',
          invoiceId: 'inv-1',
          createdAt,
        },
        {
          id: 'dest-customer',
          contractId: 'contract-1',
          muxedId: '18446744073709551615',
          address: 'W-customer',
          customerId: 'cust-1',
          invoiceId: null,
          createdAt,
        },
      ])
      .run();

    const storedInvoice = database.sqlite
      .prepare('SELECT amount_minor, asset_contract_id FROM invoices WHERE id = ?')
      .get('inv-1') as { amount_minor: string; asset_contract_id: string };
    expect(storedInvoice).toEqual({
      amount_minor: maxAmount,
      asset_contract_id: 'asset-sac-1',
    });

    const storedDestinations = database.sqlite
      .prepare(
        'SELECT id, muxed_id, invoice_id FROM destinations WHERE contract_id = ? ORDER BY id',
      )
      .all('contract-1') as { id: string; muxed_id: string; invoice_id: string | null }[];
    expect(storedDestinations).toEqual([
      { id: 'dest-customer', muxed_id: '18446744073709551615', invoice_id: null },
      { id: 'dest-invoice', muxed_id: '7', invoice_id: 'inv-1' },
    ]);
  });

  it('enforces unique external refs, invoice refs, destination ids, and addresses', () => {
    const database = migratedDatabase();
    const createdAt = '2026-12-16T00:00:00.000Z';

    database.db
      .insert(customers)
      .values({ id: 'cust-1', name: 'One', externalRef: 'ref-1', createdAt })
      .run();
    expectConstraintError(() =>
      database.db
        .insert(customers)
        .values({ id: 'cust-2', name: 'Two', externalRef: 'ref-1', createdAt })
        .run(),
    );

    // Multiple NULL external refs are allowed.
    database.db
      .insert(customers)
      .values([
        { id: 'cust-3', name: 'Three', externalRef: null, createdAt },
        { id: 'cust-4', name: 'Four', externalRef: null, createdAt },
      ])
      .run();

    database.db
      .insert(invoices)
      .values({
        id: 'inv-1',
        customerId: 'cust-1',
        reference: 'INV-1',
        assetContractId: 'asset-1',
        amountMinor: '100',
        createdAt,
      })
      .run();
    expectConstraintError(() =>
      database.db
        .insert(invoices)
        .values({
          id: 'inv-2',
          customerId: 'cust-1',
          reference: 'INV-1',
          assetContractId: 'asset-1',
          amountMinor: '100',
          createdAt,
        })
        .run(),
    );

    database.db
      .insert(destinations)
      .values({
        id: 'dest-1',
        contractId: 'contract-1',
        muxedId: '1',
        address: 'W-one',
        customerId: 'cust-1',
        invoiceId: 'inv-1',
        createdAt,
      })
      .run();

    expectConstraintError(() =>
      database.db
        .insert(destinations)
        .values({
          id: 'dest-2',
          contractId: 'contract-1',
          muxedId: '1',
          address: 'W-two',
          customerId: 'cust-1',
          invoiceId: null,
          createdAt,
        })
        .run(),
    );
    expectConstraintError(() =>
      database.db
        .insert(destinations)
        .values({
          id: 'dest-3',
          contractId: 'contract-1',
          muxedId: '2',
          address: 'W-one',
          customerId: 'cust-1',
          invoiceId: null,
          createdAt,
        })
        .run(),
    );
  });

  it('enforces foreign keys with restrictive deletes', () => {
    const database = migratedDatabase();
    const createdAt = '2026-12-16T00:00:00.000Z';

    database.db
      .insert(customers)
      .values({ id: 'cust-1', name: 'One', externalRef: null, createdAt })
      .run();
    database.db
      .insert(invoices)
      .values({
        id: 'inv-1',
        customerId: 'cust-1',
        reference: 'INV-1',
        assetContractId: 'asset-1',
        amountMinor: '100',
        createdAt,
      })
      .run();
    database.db
      .insert(destinations)
      .values({
        id: 'dest-1',
        contractId: 'contract-1',
        muxedId: '1',
        address: 'W-one',
        customerId: 'cust-1',
        invoiceId: 'inv-1',
        createdAt,
      })
      .run();

    expectConstraintError(() =>
      database.db
        .insert(invoices)
        .values({
          id: 'inv-bad',
          customerId: 'missing-customer',
          reference: 'INV-BAD',
          assetContractId: 'asset-1',
          amountMinor: '100',
          createdAt,
        })
        .run(),
    );
    expectConstraintError(() =>
      database.sqlite.prepare('DELETE FROM customers WHERE id = ?').run('cust-1'),
    );
    expectConstraintError(() =>
      database.sqlite.prepare('DELETE FROM invoices WHERE id = ?').run('inv-1'),
    );
  });

  it('rolls back a transaction when a constraint fails', () => {
    const database = migratedDatabase();
    const createdAt = '2026-12-16T00:00:00.000Z';

    expect(() =>
      database.db.transaction((tx) => {
        tx.insert(customers)
          .values({ id: 'cust-rollback', name: 'Rollback', externalRef: null, createdAt })
          .run();
        tx.insert(destinations)
          .values({
            id: 'dest-bad',
            contractId: 'contract-1',
            muxedId: '1',
            address: 'W-one',
            customerId: 'missing-customer',
            invoiceId: null,
            createdAt,
          })
          .run();
      }),
    ).toThrow(/FOREIGN KEY constraint failed/);

    const row = database.sqlite
      .prepare('SELECT COUNT(*) AS count FROM customers WHERE id = ?')
      .get('cust-rollback') as { count: number };
    expect(row.count).toBe(0);
  });

  it('persists across file-backed connections after migrations', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'muxledger-product-schema-'));
    directories.push(directory);
    const databasePath = path.join(directory, 'product.db');
    const first = createDatabase({ path: databasePath });
    databases.push(first);
    runMigrations(first, path.join(process.cwd(), 'drizzle'));

    first.db
      .insert(customers)
      .values({
        id: 'cust-1',
        name: 'Acme',
        externalRef: null,
        createdAt: '2026-12-16T00:00:00.000Z',
      })
      .run();
    first.close();

    const second = createDatabase({ path: databasePath });
    databases.push(second);
    const row = second.sqlite.prepare('SELECT name FROM customers WHERE id = ?').get('cust-1') as {
      name: string;
    };
    expect(row.name).toBe('Acme');
  });
});
