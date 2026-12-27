import { Address, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getEvents: vi.fn(), getLedgerEntries: vi.fn() }));

vi.mock('@stellar/stellar-sdk/rpc', () => ({
  Server: class {
    getEvents(...args: unknown[]): unknown {
      return mocks.getEvents(...args);
    }

    getLedgerEntries(...args: unknown[]): unknown {
      return mocks.getLedgerEntries(...args);
    }
  },
}));

import { createSorobanRpcClient } from './rpc.js';

const CONTRACT = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4';
const RPC_URL = 'https://soroban-testnet.stellar.org';
const REQUEST = {
  assetContractId: CONTRACT,
  treasuryContractId: CONTRACT,
  startLedger: 1,
  endLedger: 2,
};
/** Copied from testnet: the end of ledger 6292842, and an event in ledger 6403705. */
const END_OF_LEDGER = '0027027554883862527-4294967295';
const INSIDE_LEDGER = '0027503703548231680-0000000013';

function rawEvent(overrides: Record<string, unknown> = {}) {
  return {
    id: 'event-1',
    type: 'contract',
    ledger: 100,
    ledgerClosedAt: '2026-12-16T00:00:00Z',
    transactionIndex: 0,
    operationIndex: 0,
    txHash: 'ABCDEF',
    contractId: { contractId: () => CONTRACT },
    topic: [],
    value: {},
    ...overrides,
  };
}

function page(events: unknown[]) {
  return { latestLedger: 100, oldestLedger: 50, cursor: END_OF_LEDGER, events };
}

describe('Soroban RPC event validation', () => {
  beforeEach(() => {
    mocks.getEvents.mockReset();
  });

  it('maps a valid system event with no contract id', async () => {
    mocks.getEvents.mockResolvedValue(page([rawEvent({ type: 'system', contractId: undefined })]));
    const client = createSorobanRpcClient({ rpcUrl: RPC_URL });

    await expect(client.getEvents(REQUEST)).resolves.toMatchObject({
      events: [{ id: 'event-1', contractId: null, txHash: 'abcdef' }],
    });
  });

  it('wraps invalid contract wrappers and throwing getters as safe RPC errors', async () => {
    const client = createSorobanRpcClient({ rpcUrl: RPC_URL });
    for (const contractId of [
      { contractId: () => 'not-a-contract' },
      { contractId: () => 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7' },
      { contractId: 'not-a-function' },
      {
        contractId: () => {
          throw new Error('sdk detail with sensitive value');
        },
      },
      'raw-string-contract-id',
    ]) {
      mocks.getEvents.mockResolvedValue(page([rawEvent({ contractId })]));
      try {
        await client.getEvents(REQUEST);
        throw new Error('Expected getEvents to reject');
      } catch (error) {
        expect(error).toMatchObject({ code: 'STELLAR_RPC_ERROR', operation: 'getEvents' });
        expect((error as Error).message).not.toContain('sensitive');
      }
    }
  });

  it('rejects contract events without a contract id', async () => {
    mocks.getEvents.mockResolvedValue(page([rawEvent({ contractId: null })]));
    const client = createSorobanRpcClient({ rpcUrl: RPC_URL });
    await expect(client.getEvents(REQUEST)).rejects.toMatchObject({
      code: 'STELLAR_RPC_ERROR',
      operation: 'getEvents',
    });
  });

  it('says how far it read, which an empty page does not', async () => {
    const client = createSorobanRpcClient({ rpcUrl: RPC_URL });

    mocks.getEvents.mockResolvedValue(page([]));
    await expect(client.getEvents({ ...REQUEST, endLedger: 7_000_000 })).resolves.toMatchObject({
      events: [],
      completeThroughLedger: 6_292_842,
    });

    // The page is full, so the rest of its last ledger may be on the next one.
    mocks.getEvents.mockResolvedValue({ ...page([rawEvent()]), cursor: INSIDE_LEDGER });
    await expect(client.getEvents({ ...REQUEST, limit: 1 })).resolves.toMatchObject({
      completeThroughLedger: 6_403_704,
    });

    mocks.getEvents.mockResolvedValue({ ...page([]), cursor: 'not a position' });
    await expect(client.getEvents(REQUEST)).rejects.toMatchObject({ operation: 'getEvents' });
  });

  it('asks only for transfers that touch the treasury', async () => {
    mocks.getEvents.mockResolvedValue(page([]));
    await createSorobanRpcClient({ rpcUrl: RPC_URL }).getEvents(REQUEST);

    const transfer = 'AAAADwAAAAh0cmFuc2Zlcg==';
    const treasury = new Address(CONTRACT).toScVal().toXDR('base64');
    expect(mocks.getEvents.mock.calls[0]?.[0]).toMatchObject({
      filters: [
        {
          contractIds: [CONTRACT],
          topics: [
            [transfer, '*', treasury, '**'],
            [transfer, treasury, '**'],
            // What a transfer from, and to, the asset's issuer is announced as.
            ['AAAADwAAAARtaW50', treasury, '**'],
            ['AAAADwAAAARidXJu', treasury, '**'],
            ['AAAADwAAAAhjbGF3YmFjaw==', treasury, '**'],
          ],
        },
        { contractIds: [CONTRACT] },
      ],
    });
  });
});

describe('getTreasury', () => {
  const contractData = (val: unknown, lastModifiedLedgerSeq = 90) => ({
    val: { type: 'contractData', value: { val } },
    lastModifiedLedgerSeq,
  });
  const balance = (amount: unknown) =>
    contractData(
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal('amount', { type: 'symbol' }),
          val: nativeToScVal(amount, { type: typeof amount === 'bigint' ? 'i128' : 'string' }),
        }),
      ]),
    );
  const foreignInstance = contractData(
    xdr.ScVal.scvContractInstance(
      new xdr.ScContractInstance({
        executable: xdr.ContractExecutable.contractExecutableStellarAsset(),
        storage: null,
      }),
    ),
    10,
  );
  const read = () => createSorobanRpcClient({ rpcUrl: RPC_URL }).getTreasury(CONTRACT, CONTRACT);

  beforeEach(() => {
    mocks.getLedgerEntries.mockReset();
  });

  it('reads balance and instance from one request, in whatever order they come back', async () => {
    for (const entries of [
      [balance(7n), foreignInstance],
      [foreignInstance, balance(7n)],
    ]) {
      mocks.getLedgerEntries.mockResolvedValue({ entries, latestLedger: 100 });
      await expect(read()).resolves.toEqual({
        balanceMinor: '7',
        lastModifiedLedger: 90,
        asOfLedger: 100,
        terms: null,
      });
    }
    expect(mocks.getLedgerEntries.mock.lastCall).toHaveLength(2);
  });

  it('reads a treasury that never held the asset as an empty one', async () => {
    mocks.getLedgerEntries.mockResolvedValue({ entries: [foreignInstance], latestLedger: 100 });
    await expect(read()).resolves.toMatchObject({ balanceMinor: '0', lastModifiedLedger: null });
  });

  it('refuses a balance it cannot read', async () => {
    mocks.getLedgerEntries.mockResolvedValue({ entries: [balance('7')], latestLedger: 100 });
    await expect(read()).rejects.toMatchObject({ operation: 'getLedgerEntries' });
  });
});
