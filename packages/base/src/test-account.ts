import {
  encodePacked,
  hexToBigInt,
  http,
  maxUint256,
  parseAbi,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { baseSepolia } from 'viem/chains';

import { USDC_ON_BASE, quoteBurn } from './cctp';
import { BasePaymentError } from './error';
import { baseClient, usdcOnBase, type BasePayer } from './pay';

/**
 * A throwaway account on Base Sepolia that pays without a wallet, a faucet or any
 * ETH. It gets its USDC from a Stellar test account and pays Base's fees in USDC,
 * through Circle's paymaster. That needs the account to act as a smart account
 * (EIP-7702) and a bundler that takes its orders. It never holds real money.
 */

const PAYMASTER: Address = '0x3BA9A96eE3eFf3A69E2B18886AcF52027EFF8966';
/** Pimlico runs it for testnets, for anyone. */
const BUNDLER_URL = 'https://public.pimlico.io/v2/84532/rpc';
/** The most it may take for one payment, in six decimals. In December 2026 it took 0.007 USDC. */
const FEE_ALLOWANCE = 250_000n;
const FUNDS_TIMEOUT_MS = 120_000;
const POLL_MS = 1500;

export { generatePrivateKey as createTestKey } from 'viem/accounts';

export type TestKey = Hex;

export function testAddress(key: TestKey): Address {
  return privateKeyToAccount(key).address;
}

/** What the account still needs to pay `amountMinor`, in Stellar's seven decimals. */
export async function missingFunds(address: Address, amountMinor: string): Promise<string> {
  const [{ amount }, balance] = await Promise.all([quoteBurn(amountMinor), usdcOnBase(address)]);
  const missing = amount + FEE_ALLOWANCE - balance;
  return (missing > 0n ? missing * 10n : 0n).toString();
}

export async function waitForFunds(address: Address, amountMinor: string): Promise<void> {
  const deadline = Date.now() + FUNDS_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if ((await missingFunds(address, amountMinor).catch(() => null)) === '0') {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new BasePaymentError(
    'The USDC for the test account did not reach Base in time. Try again in a minute.',
  );
}

const permitAbi = parseAbi([
  'function name() view returns (string)',
  'function version() view returns (string)',
  'function nonces(address owner) view returns (uint256)',
]);

export async function testPayer(key: TestKey): Promise<BasePayer> {
  const { createBundlerClient, toSimple7702SmartAccount } =
    await import('viem/account-abstraction');
  const client = baseClient();
  const owner = privateKeyToAccount(key);
  const account = await toSimple7702SmartAccount({ client, owner });

  /** Lets the paymaster take its fee, with a signature instead of a transaction. */
  async function permit(): Promise<Hex> {
    const usdc = { address: USDC_ON_BASE, abi: permitAbi } as const;
    const [name, version, nonce] = await Promise.all([
      client.readContract({ ...usdc, functionName: 'name' }),
      client.readContract({ ...usdc, functionName: 'version' }),
      client.readContract({ ...usdc, functionName: 'nonces', args: [owner.address] }),
    ]);
    return owner.signTypedData({
      domain: { name, version, chainId: baseSepolia.id, verifyingContract: USDC_ON_BASE },
      primaryType: 'Permit',
      types: {
        Permit: [
          { name: 'owner', type: 'address' },
          { name: 'spender', type: 'address' },
          { name: 'value', type: 'uint256' },
          { name: 'nonce', type: 'uint256' },
          { name: 'deadline', type: 'uint256' },
        ],
      },
      message: {
        owner: owner.address,
        spender: PAYMASTER,
        value: FEE_ALLOWANCE,
        nonce,
        deadline: maxUint256,
      },
    });
  }

  const bundler = createBundlerClient({
    account,
    client,
    transport: http(BUNDLER_URL),
    // The public bundler answers 20 requests a minute.
    pollingInterval: 2000,
    paymaster: {
      getPaymasterData: async () => ({
        paymaster: PAYMASTER,
        paymasterData: encodePacked(
          ['uint8', 'address', 'uint256', 'bytes'],
          [0, USDC_ON_BASE, FEE_ALLOWANCE, await permit()],
        ),
        paymasterVerificationGasLimit: 200_000n,
        paymasterPostOpGasLimit: 35_000n,
        isFinal: true,
      }),
    },
    userOperation: {
      estimateFeesPerGas: async ({ bundlerClient }) => {
        const { standard } = await bundlerClient.request<{
          Method: 'pimlico_getUserOperationGasPrice';
          Parameters?: undefined;
          ReturnType: { standard: { maxFeePerGas: Hex; maxPriorityFeePerGas: Hex } };
        }>({ method: 'pimlico_getUserOperationGasPrice' });
        return {
          maxFeePerGas: hexToBigInt(standard.maxFeePerGas),
          maxPriorityFeePerGas: hexToBigInt(standard.maxPriorityFeePerGas),
        };
      },
    },
  });

  return {
    address: owner.address,
    async send(calls, onSent) {
      const authorization = await owner.signAuthorization({
        chainId: baseSepolia.id,
        nonce: await client.getTransactionCount({ address: owner.address }),
        contractAddress: account.authorization.address,
      });
      const operation = await bundler.sendUserOperation({ account, authorization, calls });
      const { success, receipt } = await bundler
        .waitForUserOperationReceipt({ hash: operation })
        .catch(() => {
          throw new BasePaymentError(
            'Base has not confirmed this payment, and it may still go through. Wait a few minutes before you pay again.',
          );
        });
      if (!success) {
        throw new BasePaymentError('The payment failed on Base. No USDC moved.', {
          noPayment: true,
        });
      }
      onSent(receipt.transactionHash);
      return receipt.transactionHash;
    },
  };
}
