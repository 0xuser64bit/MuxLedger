import { describe, expect, it } from 'vitest';

import type { AssetBook } from '../src/config/env.js';
import { formatTotals, sumByAsset } from '../src/lib/asset-totals.js';

const XLM = { code: 'XLM', decimals: 7 };
const USDC = { code: 'USDC', decimals: 6, contractId: 'usdc' };
const ASSETS: AssetBook = {
  main: XLM,
  more: [USDC],
  of: (id) => (id === USDC.contractId ? USDC : XLM),
};

describe('totals in several assets', () => {
  it('writes each in its own code and decimals, and leaves out empty ones', () => {
    const row = (xlm: string, usdc: string) => [
      { assetContractId: 'xlm', dueMinor: xlm },
      { assetContractId: 'usdc', dueMinor: usdc },
    ];
    expect(formatTotals(row('10000000', '2500000'), 'dueMinor', ASSETS)).toEqual([
      '1.00 XLM',
      '2.50 USDC',
    ]);
    expect(formatTotals(row('0', '2500000'), 'dueMinor', ASSETS)).toEqual(['2.50 USDC']);
    expect(formatTotals(row('0', '0'), 'dueMinor', ASSETS)).toEqual(['0.00 XLM']);
    expect(formatTotals([], 'dueMinor', ASSETS)).toEqual(['0.00 XLM']);
  });

  it('adds payments up only within an asset', () => {
    expect(
      sumByAsset([
        { assetContractId: 'usdc', amountMinor: '1' },
        { assetContractId: 'xlm', amountMinor: '9007199254740993' },
        { assetContractId: 'usdc', amountMinor: '2' },
      ]),
    ).toEqual([
      { assetContractId: 'usdc', amountMinor: '3' },
      { assetContractId: 'xlm', amountMinor: '9007199254740993' },
    ]);
  });
});
