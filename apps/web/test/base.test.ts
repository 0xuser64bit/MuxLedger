import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { burnHash, pendingBurn } from '../src/lib/client/base';
import { contentSecurityPolicy } from '../src/lib/server/csp';

const HASH = `0x${'ab'.repeat(32)}` as const;
const INVOICE = '6c690cf2-abb6-49b4-a552-99c5ef7f0f4d';

describe('a payment that has left Base', () => {
  let stored: Map<string, string>;

  beforeEach(() => {
    stored = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    });
  });

  afterEach(() => {
    pendingBurn.forget(INVOICE);
    vi.unstubAllGlobals();
  });

  it('is remembered for its own invoice until it is delivered', () => {
    pendingBurn.save(INVOICE, HASH);
    expect(pendingBurn.read(INVOICE)).toBe(HASH);
    expect(pendingBurn.read('another-invoice')).toBeNull();

    pendingBurn.forget(INVOICE);
    expect(pendingBurn.read(INVOICE)).toBeNull();
    expect(stored.size).toBe(0);
  });

  it('is remembered in the tab when the browser blocks storage', () => {
    const blocked = () => {
      throw new Error('SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });
    pendingBurn.save(INVOICE, HASH);
    expect(pendingBurn.read(INVOICE)).toBe(HASH);
    pendingBurn.forget(INVOICE);
    expect(pendingBurn.read(INVOICE)).toBeNull();
  });

  it('ignores anything that is not a transaction hash', () => {
    expect(burnHash(HASH)).toBe(HASH);
    for (const value of [undefined, null, '', 'ab'.repeat(32), `${HASH}0`, '0x<script>', [HASH]]) {
      expect(burnHash(value)).toBeNull();
    }
  });
});

describe('what a page may connect to', () => {
  const connections = (payFromBase: boolean) =>
    contentSecurityPolicy('n', { development: false, payFromBase })
      .split('; ')
      .find((directive) => directive.startsWith('connect-src'));

  it('is Stellar testnet alone, unless paying from Base is on', () => {
    expect(connections(false)).toBe(
      "connect-src 'self' https://soroban-testnet.stellar.org https://friendbot.stellar.org",
    );
    expect(connections(true)).toBe(
      `${connections(false)} https://iris-api-sandbox.circle.com https://sepolia.base.org https://public.pimlico.io`,
    );
  });
});
