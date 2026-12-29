import { afterEach, describe, expect, it, vi } from 'vitest';

import { walletPayer } from './wallet';

const ACCOUNT = '0x3f01600C7D716e0057424CA6c67Dec68b01fC6E4';
type Answers = Record<string, (params: unknown) => unknown>;

/** A browser with one wallet, which answers like the real ones do. */
function install(answers: Answers) {
  const asked: string[] = [];
  const provider = {
    request: async ({ method, params }: { method: string; params?: unknown }) => {
      asked.push(method);
      return answers[method]?.(params) ?? null;
    },
  };
  vi.stubGlobal('window', Object.assign(new EventTarget(), { ethereum: provider }));
  return { asked, provider };
}

const refuse = (code: number) => () => {
  throw Object.assign(new Error('refused'), { code });
};

describe('walletPayer', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('connects an account on Base Sepolia', async () => {
    const chains: unknown[] = [];
    install({
      eth_requestAccounts: () => [ACCOUNT],
      wallet_switchEthereumChain: (params) => void chains.push(params),
    });
    expect((await walletPayer()).address).toBe(ACCOUNT);
    expect(chains).toEqual([[{ chainId: '0x14a34' }]]);
  });

  it('adds the network to a wallet that does not know it', async () => {
    const { asked } = install({
      eth_requestAccounts: () => [ACCOUNT],
      wallet_switchEthereumChain: refuse(4902),
    });
    await walletPayer();
    expect(asked).toContain('wallet_addEthereumChain');
  });

  it('finds a wallet that only announces itself', async () => {
    const { provider } = install({ eth_requestAccounts: () => [ACCOUNT] });
    const page = new EventTarget();
    page.addEventListener('eip6963:requestProvider', () => {
      page.dispatchEvent(
        Object.assign(new Event('eip6963:announceProvider'), { detail: { provider } }),
      );
    });
    vi.stubGlobal('window', page);
    expect((await walletPayer()).address).toBe(ACCOUNT);
  });

  it('explains a missing wallet and a declined request', async () => {
    vi.stubGlobal('window', new EventTarget());
    await expect(walletPayer()).rejects.toThrow('No wallet for Base was found in this browser.');
    install({ eth_requestAccounts: refuse(4001) });
    await expect(walletPayer()).rejects.toThrow('You declined the request in your wallet.');
  });
});
