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

/** What Base answers when it is asked for the account's ETH. */
function holdEth(wei: bigint) {
  vi.stubGlobal('fetch', async () =>
    Response.json({ jsonrpc: '2.0', id: 1, result: `0x${wei.toString(16)}` }),
  );
}

const refuse =
  (code: number, message = 'refused') =>
  () => {
    throw Object.assign(new Error(message), { code });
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

  // Phantom refuses a test network until its Testnet Mode is on.
  it('says what to do when a wallet will not switch to the test network', async () => {
    for (const code of [4902, 4200, -32601, -32603]) {
      install({
        eth_requestAccounts: () => [ACCOUNT],
        wallet_switchEthereumChain: refuse(code),
        wallet_addEthereumChain: refuse(-32601),
      });
      await expect(walletPayer()).rejects.toThrow(
        'Your wallet did not switch to Base Sepolia, a test network. If it has a testnet mode, turn it on and try again.',
      );
    }
  });

  it('points at a request that is still open in the wallet', async () => {
    install({ eth_requestAccounts: refuse(-32002) });
    await expect(walletPayer()).rejects.toThrow(
      'Your wallet is still waiting for an answer. Open it, answer there, and try again.',
    );
  });

  it('passes on why a wallet refused to send', async () => {
    holdEth(10n ** 15n);
    install({
      eth_requestAccounts: () => [ACCOUNT],
      eth_chainId: () => '0x14a34',
      eth_sendTransaction: refuse(-32603, 'the device is locked'),
    });
    const payer = await walletPayer();
    await expect(payer.send([{ to: ACCOUNT, data: '0x' }], () => undefined)).rejects.toThrow(
      'Your wallet could not do this. It says: the device is locked',
    );
  });

  // Wallets word this in their own way, or only let the payer close the window.
  it('says when the account cannot pay the network fee', async () => {
    for (const [wei, code, reason] of [
      [0n, -32603, 'Unexpected error'],
      [0n, 4001, 'User rejected the request'],
      [1n, -32000, 'insufficient funds for gas * price + value'],
    ] as const) {
      holdEth(wei);
      install({
        eth_requestAccounts: () => [ACCOUNT],
        eth_chainId: () => '0x14a34',
        eth_sendTransaction: refuse(code, reason),
        wallet_sendTransaction: refuse(-32601),
      });
      const payer = await walletPayer();
      await expect(payer.send([{ to: ACCOUNT, data: '0x' }], () => undefined)).rejects.toThrow(
        'This account needs a little ETH on Base Sepolia for the network fee.',
      );
    }
  });

  it('still says that the payer declined, when the fee was not the problem', async () => {
    holdEth(10n ** 15n);
    install({
      eth_requestAccounts: () => [ACCOUNT],
      eth_chainId: () => '0x14a34',
      eth_sendTransaction: refuse(4001),
    });
    const payer = await walletPayer();
    await expect(payer.send([{ to: ACCOUNT, data: '0x' }], () => undefined)).rejects.toThrow(
      'You declined the request in your wallet.',
    );
  });

  it('does not send while the wallet is on another network', async () => {
    const { asked } = install({
      eth_requestAccounts: () => [ACCOUNT],
      eth_chainId: () => '0x1',
    });
    const payer = await walletPayer();
    await expect(payer.send([{ to: ACCOUNT, data: '0x' }], () => undefined)).rejects.toThrow(
      'Your wallet did not switch to Base Sepolia',
    );
    expect(asked).not.toContain('eth_sendTransaction');
  });
});
