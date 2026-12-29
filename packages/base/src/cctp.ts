import {
  encodeFunctionData,
  erc20Abi,
  hexToBigInt,
  hexToNumber,
  parseAbi,
  size,
  slice,
  toHex,
  type Address,
  type Hash,
  type Hex,
} from 'viem';

import { BasePaymentError } from './error';

/**
 * Circle's CCTP, as far as a payment from Base to Stellar needs it: USDC is burned
 * on Base, Circle signs a message that says so, and whoever delivers that message
 * to Stellar has the same amount minted there. Testnet only.
 */

export const USDC_ON_BASE: Address = '0x036CbD53842c5426634e7929541eC2318f3dCF7e';
const TOKEN_MESSENGER: Address = '0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA';
const CIRCLE_API = 'https://iris-api-sandbox.circle.com/v2';
const BASE_DOMAIN = 6;
const STELLAR_DOMAIN = 27;
/** Asks for a signature within seconds. Without it Circle waits about 20 minutes. */
const FAST = 1000;

const REQUEST_TIMEOUT_MS = 15_000;
const POLL_MS = 1000;
const SLOW_POLL_MS = 5000;
/** A fast signature takes a few seconds. After this it is probably not coming. */
const SLOW_MS = 30_000;
/** Circle sees a burn within a few seconds. */
const UNKNOWN_MS = 60_000;

/** Where a payment goes: our contract on Stellar, and the invoice's number. */
export interface Target {
  /** The receiving contract's ID, as 32 bytes. */
  readonly receiver: Hex;
  /** The invoice's `u64`, as a decimal string. */
  readonly number: string;
}

export interface Burn {
  /** In USDC's six decimals on Base. */
  readonly amount: bigint;
  readonly maxFee: bigint;
}

export interface Call {
  readonly to: Address;
  readonly data: Hex;
}

/** A burn that Circle signed, ready to be delivered on Stellar. */
export interface SignedBurn {
  readonly message: Hex;
  readonly attestation: Hex;
}

/** Fees come in hundredths of a percent with up to three decimals, like 1.3. */
const FEE_SCALE = 10_000_000n;

/**
 * The smallest burn that still brings `due` to Stellar after Circle's fee, which
 * Circle rounds down. Sending less would leave the invoice open by a fraction.
 */
export function burnFor(due: bigint, feeRate: bigint): Burn {
  const feeOf = (amount: bigint) => (amount * feeRate) / FEE_SCALE;
  let amount = (due * FEE_SCALE) / (FEE_SCALE - feeRate);
  while (amount - feeOf(amount) < due) {
    amount += 1n;
  }
  return { amount, maxFee: feeOf(amount) };
}

/** Takes an amount in Stellar's seven decimals, and rounds it up to Base's six. */
export async function quoteBurn(amountMinor: string): Promise<Burn> {
  const fees = await askCircle<{ finalityThreshold: number; minimumFee: number }[]>(
    `/burn/USDC/fees/${BASE_DOMAIN}/${STELLAR_DOMAIN}`,
  );
  const fast = fees?.find(({ finalityThreshold }) => finalityThreshold === FAST);
  if (!fast) {
    throw new BasePaymentError('Circle did not say what it charges. Try again in a minute.');
  }
  return burnFor((BigInt(amountMinor) + 9n) / 10n, BigInt(Math.round(fast.minimumFee * 1000)));
}

const tokenMessengerAbi = parseAbi([
  'function depositForBurnWithHook(uint256 amount, uint32 destinationDomain, bytes32 mintRecipient, address burnToken, bytes32 destinationCaller, uint256 maxFee, uint32 minFinalityThreshold, bytes hookData)',
]);

/** What the payer's account has to do on Base. */
export function burnCalls({ amount, maxFee }: Burn, { receiver, number }: Target): Call[] {
  return [
    {
      to: USDC_ON_BASE,
      data: encodeFunctionData({
        abi: erc20Abi,
        functionName: 'approve',
        args: [TOKEN_MESSENGER, amount],
      }),
    },
    {
      to: TOKEN_MESSENGER,
      data: encodeFunctionData({
        abi: tokenMessengerAbi,
        functionName: 'depositForBurnWithHook',
        // The receiver is both who gets the USDC and who may deliver the message.
        // If anybody could, it would be minted without being passed on.
        args: [
          amount,
          STELLAR_DOMAIN,
          receiver,
          USDC_ON_BASE,
          receiver,
          maxFee,
          FAST,
          toHex(BigInt(number), { size: 8 }),
        ],
      }),
    },
  ];
}

// Where CCTP V2 puts things in a message, and in the burn that is its body.
const NONCE = 12;
const BODY = 148;
const MINT_RECIPIENT = BODY + 36;
const EXPIRES_AT = BODY + 196;
const HOOK_DATA = BODY + 228;

function isFor(message: Hex, { receiver, number }: Target): boolean {
  return (
    size(message) === HOOK_DATA + 8 &&
    slice(message, MINT_RECIPIENT, MINT_RECIPIENT + 32) === receiver.toLowerCase() &&
    hexToBigInt(slice(message, HOOK_DATA)) === BigInt(number)
  );
}

/** A fast signature is good for about a day. Zero means that it does not expire. */
function hasExpired(message: Hex, latestLedger: number): boolean {
  const expiresAt = hexToNumber(slice(message, EXPIRES_AT, EXPIRES_AT + 32));
  return expiresAt !== 0 && expiresAt <= latestLedger;
}

/**
 * Waits until Circle has signed the burn in `burnHash`. The transaction may come
 * from a payer who types it in, so it has to pay this target and no other.
 */
export async function signedBurn(
  burnHash: Hash,
  target: Target,
  {
    latestLedger,
    onSlow = () => undefined,
  }: { readonly latestLedger: number; readonly onSlow?: () => void },
): Promise<SignedBurn> {
  const startedAt = Date.now();
  let known = false;
  let askedAgain = false;
  for (;;) {
    const answer = await askCircle<{
      messages?: { status: string; message: Hex; attestation: Hex }[];
    }>(`/messages/${BASE_DOMAIN}?transactionHash=${burnHash}`).catch(() => null);
    const burns = answer?.messages ?? [];
    known ||= burns.length > 0;

    const signed = burns.filter(({ status }) => status === 'complete');
    const ours = signed.find(({ message }) => isFor(message, target));
    if (ours && !hasExpired(ours.message, latestLedger)) {
      return { message: ours.message, attestation: ours.attestation };
    }
    if (ours && !askedAgain) {
      const nonce = slice(ours.message, NONCE, NONCE + 32);
      askedAgain = await askCircle(`/reattest/${nonce}`, 'POST').then(
        () => true,
        () => false,
      );
    }
    if (!ours && signed.length > 0 && signed.length === burns.length) {
      throw new BasePaymentError('That transaction on Base does not pay this invoice.', {
        noPayment: true,
      });
    }

    const elapsed = Date.now() - startedAt;
    if (!known && elapsed > UNKNOWN_MS) {
      throw new BasePaymentError(
        'Circle does not know this transaction yet, or cannot be reached. Nothing is lost. Try again in a minute.',
      );
    }
    if (elapsed > SLOW_MS) {
      onSlow();
    }
    await new Promise((resolve) => setTimeout(resolve, elapsed > SLOW_MS ? SLOW_POLL_MS : POLL_MS));
  }
}

/** Null when Circle knows nothing under that path. */
async function askCircle<T>(path: string, method: 'GET' | 'POST' = 'GET'): Promise<T | null> {
  const response = await fetch(`${CIRCLE_API}${path}`, {
    method,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  }).catch(() => null);
  if (response?.status === 404) {
    return null;
  }
  if (!response?.ok) {
    throw new BasePaymentError('Circle cannot be reached. Try again in a minute.');
  }
  return (await response.json()) as T;
}
