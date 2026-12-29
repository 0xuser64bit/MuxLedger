import {
  createPublicClient,
  erc20Abi,
  formatUnits,
  http,
  type Address,
  type Hash,
  type PublicClient,
} from 'viem';
import { baseSepolia } from 'viem/chains';

import { USDC_ON_BASE, burnCalls, quoteBurn, type Call, type Target } from './cctp';
import { BasePaymentError } from './error';

const RPC_URL = 'https://sepolia.base.org';

/** An account on Base that can be asked to do something. */
export interface BasePayer {
  readonly address: Address;
  /**
   * Makes the calls in order and returns the transaction with the last one, once
   * Base has confirmed it. `onSent` gets it earlier, when it can no longer be
   * taken back.
   */
  readonly send: (calls: readonly Call[], onSent: (hash: Hash) => void) => Promise<Hash>;
}

export function baseClient(): PublicClient {
  return createPublicClient({ chain: baseSepolia, transport: http(RPC_URL) }) as PublicClient;
}

export function usdcOnBase(address: Address): Promise<bigint> {
  return baseClient().readContract({
    address: USDC_ON_BASE,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [address],
  });
}

/**
 * Burns what an invoice needs. From `onSent` on the money is on its way, and
 * `signedBurn` with that transaction picks it up, in this tab or in another one.
 */
export async function burnOnBase(
  payer: BasePayer,
  {
    amountMinor,
    onSent,
    ...target
  }: Target & { readonly amountMinor: string; readonly onSent: (hash: Hash) => void },
): Promise<Hash> {
  const [burn, balance] = await Promise.all([quoteBurn(amountMinor), usdcOnBase(payer.address)]);
  if (balance < burn.amount) {
    throw new BasePaymentError(
      `This account holds ${formatUnits(balance, 6)} USDC on Base Sepolia, and this payment needs ${formatUnits(burn.amount, 6)}. You can get more at faucet.circle.com.`,
    );
  }
  return payer.send(burnCalls(burn, target), onSent);
}

export async function confirm(client: PublicClient, hash: Hash): Promise<Hash> {
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status === 'reverted') {
    throw new BasePaymentError('The payment failed on Base. No USDC moved.', { noPayment: true });
  }
  // A payer who speeds a transaction up in their wallet replaces it.
  return receipt.transactionHash;
}
