import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getEvents: vi.fn() }));

vi.mock('@stellar/stellar-sdk/rpc', () => ({
  Server: class {
    getEvents(...args: unknown[]): unknown {
      return mocks.getEvents(...args);
    }
  },
}));

import { createSorobanRpcClient } from './rpc.js';

const CONTRACT = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4';
const RPC_URL = 'https://soroban-testnet.stellar.org';
const REQUEST = { contractIds: [CONTRACT], startLedger: 1, endLedger: 2 };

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
  return { latestLedger: 100, oldestLedger: 50, cursor: 'cursor-1', events };
}

describe('Soroban RPC event validation', () => {
  beforeEach(() => {
    mocks.getEvents.mockReset();
  });

  it('maps a valid system event with no contract id', async () => {
    mocks.getEvents.mockResolvedValue(page([rawEvent({ type: 'system', contractId: undefined })]));
    const client = createSorobanRpcClient({ rpcUrl: RPC_URL });

    await expect(client.getEvents(REQUEST)).resolves.toMatchObject({
      cursor: 'cursor-1',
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
});
