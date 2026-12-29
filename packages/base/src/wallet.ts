import { createWalletClient, custom, type EIP1193Provider } from 'viem';
import { baseSepolia } from 'viem/chains';

import { BasePaymentError } from './error';
import { baseClient, confirm, type BasePayer } from './pay';

const DECLINED = 4001;
const UNKNOWN_CHAIN = 4902;

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

/** The wallet that claimed `window.ethereum`, or else the first to announce itself (EIP-6963). */
function findProvider(): EIP1193Provider | null {
  if (window.ethereum) {
    return window.ethereum;
  }
  const announced: EIP1193Provider[] = [];
  const listen = (event: Event) => {
    announced.push((event as CustomEvent<{ provider: EIP1193Provider }>).detail.provider);
  };
  window.addEventListener('eip6963:announceProvider', listen);
  window.dispatchEvent(new Event('eip6963:requestProvider'));
  window.removeEventListener('eip6963:announceProvider', listen);
  return announced[0] ?? null;
}

/** Wallets nest the reason, so look for the code at every level. */
function hasCode(error: unknown, code: number): boolean {
  for (let each = error; each instanceof Object; each = 'cause' in each ? each.cause : null) {
    if ('code' in each && each.code === code) {
      return true;
    }
  }
  return false;
}

async function ask<T>(request: Promise<T>): Promise<T> {
  return request.catch((error: unknown) => {
    throw hasCode(error, DECLINED)
      ? new BasePaymentError('You declined the request in your wallet.')
      : error;
  });
}

/** Connects a browser wallet and switches it to Base Sepolia. */
export async function walletPayer(): Promise<BasePayer> {
  const provider = findProvider();
  if (provider === null) {
    throw new BasePaymentError('No wallet for Base was found in this browser.');
  }
  const wallet = createWalletClient({ chain: baseSepolia, transport: custom(provider) });
  const [address] = await ask(wallet.requestAddresses());
  if (address === undefined) {
    throw new BasePaymentError('Your wallet did not share an account.');
  }
  await ask(
    wallet.switchChain({ id: baseSepolia.id }).catch((error: unknown) => {
      if (!hasCode(error, UNKNOWN_CHAIN)) {
        throw error;
      }
      return wallet.addChain({ chain: baseSepolia });
    }),
  );

  const client = baseClient();
  return {
    address,
    async send(calls, onSent) {
      let last: `0x${string}` | null = null;
      for (const [index, call] of calls.entries()) {
        const hash = await ask(wallet.sendTransaction({ account: address, ...call }));
        if (index === calls.length - 1) {
          onSent(hash);
        }
        last = await confirm(client, hash);
      }
      if (last === null) {
        throw new Error('Nothing to send');
      }
      return last;
    },
  };
}
