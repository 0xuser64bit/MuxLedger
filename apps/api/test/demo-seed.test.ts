import { describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import { DEMO_ASSET_CONTRACT_ID, DEMO_CONTRACT_ID, seedDemoData } from '../src/db/demo-seed.js';
import { TEST_API_ACCESS_TOKEN, makeTestEnv, migratedTestDatabase, testLogger } from './helpers.js';

describe('seedDemoData', () => {
  it('loads books that balance, and nothing more the second time', async () => {
    const database = migratedTestDatabase();
    expect(seedDemoData(database)).toMatchObject({ invoices: 6, chainPayments: 7, refunds: 1 });
    expect(Object.values(seedDemoData(database)).every((changes) => changes === 0)).toBe(true);

    const config = makeTestEnv({
      STELLAR_CONTRACT_ID: DEMO_CONTRACT_ID,
      STELLAR_ASSET_CONTRACT_ID: DEMO_ASSET_CONTRACT_ID,
    });
    const app = buildApp({ config, logger: testLogger(config), database });
    const headers = { authorization: `Bearer ${TEST_API_ACCESS_TOKEN}` };
    const books = await app.inject({ url: '/v1/books', headers });
    expect(books.json()).toMatchObject({ status: 'balanced', differenceMinor: '0' });
    const invoices = await app.inject({ url: '/v1/invoices', headers });
    expect(
      invoices.json<{ reference: string; status: string }[]>().map(({ status }) => status),
    ).toEqual(expect.arrayContaining(['paid', 'partial', 'unpaid']));
    await app.close();
  });

  it('fails with a clear message when the database has not been migrated', () => {
    const database = migratedTestDatabase();
    database.sqlite.exec('DROP TABLE customers');

    expect(() => seedDemoData(database)).toThrow(/db:migrate/);
  });
});
