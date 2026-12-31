import {
  createWalletClient,
  custom,
  type Address,
  type EIP1193Provider,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { baseSepolia } from 'viem/chains';

import { BasePaymentError } from './error';
import { baseClient, confirm, type BasePayer } from './pay';

const DECLINED = 4001;
const UNKNOWN_CHAIN = 4902;
const ALREADY_ASKING = -32002;
const WRONG_NETWORK =
  'Your wallet did not switch to Base Sepolia, a test network. If it has a testnet mode, turn it on and try again.';
const NO_FEE =
  'This account needs a little ETH on Base Sepolia for the network fee. docs.base.org/get-started/get-funds lists places that give it away. Then try again.';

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

/** The error and what caused it, outermost first. Wallets nest the reason. */
function* causes(error: unknown): Generator<object> {
  for (let each = error; each instanceof Object; each = 'cause' in each ? each.cause : null) {
    yield each;
  }
}

function hasCode(error: unknown, code: number): boolean {
  return [...causes(error)].some((each) => 'code' in each && each.code === code);
}

function hasName(error: unknown, name: string): boolean {
  return [...causes(error)].some((each) => 'name' in each && each.name === name);
}

/** Says what the payer can do about it, or else repeats what the wallet said. */
function explain(error: unknown): BasePaymentError {
  if (hasCode(error, DECLINED)) {
    return new BasePaymentError('You declined the request in your wallet.');
  }
  if (hasCode(error, ALREADY_ASKING)) {
    return new BasePaymentError(
      'Your wallet is still waiting for an answer. Open it, answer there, and try again.',
    );
  }
  if (hasName(error, 'ChainMismatchError')) {
    return new BasePaymentError(WRONG_NETWORK);
  }
  const reason = [...causes(error)].findLast((each) => 'message' in each && Boolean(each.message));
  return new BasePaymentError(
    reason && 'message' in reason
      ? `Your wallet could not do this. It says: ${String(reason.message)}`
      : 'Your wallet could not do this, and did not say why.',
  );
}

async function ask<T>(request: Promise<T>): Promise<T> {
  return request.catch((error: unknown) => {
    throw explain(error);
  });
}

/**
 * Without ETH a wallet fails in its own words, or leaves the payer nothing to do
 * but decline. It is not checked beforehand, because some wallets pay the fee.
 */
async function cannotPayFee(
  client: PublicClient,
  address: Address,
  error: unknown,
): Promise<boolean> {
  if (hasName(error, 'InsufficientFundsError')) {
    return true;
  }
  if (hasName(error, 'ChainMismatchError') || hasCode(error, ALREADY_ASKING)) {
    return false;
  }
  return client.getBalance({ address }).then(
    (balance) => balance === 0n,
    () => false,
  );
}

/** A wallet that cannot switch says so in its own way, so only a refusal by the payer is told apart. */
async function switchNetwork(wallet: WalletClient): Promise<void> {
  try {
    await wallet.switchChain({ id: baseSepolia.id }).catch((error: unknown) => {
      if (!hasCode(error, UNKNOWN_CHAIN)) {
        throw error;
      }
      return wallet.addChain({ chain: baseSepolia });
    });
  } catch (error) {
    throw hasCode(error, DECLINED) || hasCode(error, ALREADY_ASKING)
      ? explain(error)
      : new BasePaymentError(WRONG_NETWORK);
  }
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
  await switchNetwork(wallet);

  const client = baseClient();
  return {
    address,
    async send(calls, onSent) {
      let last: `0x${string}` | null = null;
      for (const [index, call] of calls.entries()) {
        const hash = await wallet
          .sendTransaction({ account: address, ...call })
          .catch(async (error: unknown) => {
            throw (await cannotPayFee(client, address, error))
              ? new BasePaymentError(NO_FEE)
              : explain(error);
          });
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
