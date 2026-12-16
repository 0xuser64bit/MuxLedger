import { describe, expect, it } from 'vitest';

import { StellarRpcError, createSorobanRpcClient, isAllowedStellarRpcUrl } from './index.js';

const CONTRACT = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4';
const RPC_URL = 'https://soroban-testnet.stellar.org';

describe('isAllowedStellarRpcUrl', () => {
  it.each([
    ['testnet https', 'https://soroban-testnet.stellar.org'],
    ['https path', 'https://rpc.example.test/stellar/rpc'],
    ['localhost http', 'http://localhost:8000/rpc'],
    ['loopback ipv4 http', 'http://127.0.0.1:8000/rpc'],
    ['loopback ipv6 http', 'http://[::1]:8000/rpc'],
  ])('accepts %s', (_label, url) => {
    expect(isAllowedStellarRpcUrl(url)).toBe(true);
  });

  it.each([
    ['remote http', 'http://rpc.example.test'],
    ['ftp', 'ftp://rpc.example.test'],
    ['credentials', 'https://user:pass@rpc.example.test'],
    ['relative', '/rpc'],
    ['empty', ''],
    ['not a URL', 'rpc.example.test'],
    ['number', 8000],
    ['null', null],
  ])('rejects %s', (_label, url) => {
    expect(isAllowedStellarRpcUrl(url)).toBe(false);
  });
});

describe('createSorobanRpcClient', () => {
  it('rejects unsafe configuration without echoing URL credentials', () => {
    for (const options of [
      { rpcUrl: 'http://rpc.example.test' },
      { rpcUrl: 'https://user:super-secret@rpc.example.test' },
      { rpcUrl: RPC_URL, timeoutMs: 0 },
      { rpcUrl: RPC_URL, timeoutMs: 2_147_483_648 },
    ]) {
      try {
        createSorobanRpcClient(options);
        throw new Error('Expected client creation to fail');
      } catch (error) {
        expect(error).toBeInstanceOf(StellarRpcError);
        expect((error as StellarRpcError).operation).toBe('config');
        expect((error as Error).message).not.toContain('super-secret');
      }
    }
  });

  it('validates getEvents requests before contacting the RPC server', async () => {
    const client = createSorobanRpcClient({ rpcUrl: RPC_URL });

    await expect(
      client.getEvents({ contractIds: [], startLedger: 1, endLedger: 2 }),
    ).rejects.toMatchObject({ code: 'STELLAR_RPC_ERROR', operation: 'getEvents' });
    await expect(
      client.getEvents({ contractIds: ['GNOTACONTRACT'], startLedger: 1, endLedger: 2 }),
    ).rejects.toMatchObject({ operation: 'getEvents' });
    await expect(
      client.getEvents({ contractIds: [CONTRACT], startLedger: 2, endLedger: 2 }),
    ).rejects.toMatchObject({ operation: 'getEvents' });
    await expect(
      client.getEvents({ contractIds: [CONTRACT], startLedger: 1, endLedger: 2, limit: 0 }),
    ).rejects.toMatchObject({ operation: 'getEvents' });
    await expect(client.getEvents({ contractIds: [CONTRACT], cursor: '' })).rejects.toMatchObject({
      operation: 'getEvents',
    });
  });

  it('validates getTransaction input before contacting the RPC server', async () => {
    const client = createSorobanRpcClient({ rpcUrl: RPC_URL });

    await expect(client.getTransaction('')).rejects.toMatchObject({
      code: 'STELLAR_RPC_ERROR',
      operation: 'getTransaction',
    });
  });
});
