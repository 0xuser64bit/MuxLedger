import type { BasePayer, TestKey } from '@muxledger/base';

import type { Checkout } from '../api-client';
import { buyWithTestXlm, sessionValue, stellarClient, withTestAccount } from './testnet';

/**
 * Pays an invoice in USDC that is on Base. The USDC is burned there, Circle signs
 * that it was, and this page delivers the signature to our contract on Stellar,
 * which pays the invoice. Between the burn and the delivery the money exists only
 * as that burn, so its transaction is kept until the delivery is done.
 */

export type BaseMethod = 'test' | 'wallet';

interface Context {
  readonly checkout: Pick<Checkout, 'id' | 'address' | 'assetContractId'>;
  /** The contract that takes payments from other chains for this treasury. */
  readonly receiverId: string;
  /** Tells the payer what is going on. */
  readonly report: (status: string) => void;
}

/** What a test account on Stellar sends to Base beyond what is missing: Circle's fee for it. */
const FORWARD_FEE_MINOR = 2_000_000n;
const TRANSACTION_HASH = /^0x[0-9a-f]{64}$/i;
const testKey = sessionValue('muxledger.baseTestKey');

/** viem is large, so it loads only when someone pays from Base. */
const loadBase = () => import('@muxledger/base');

const burnKey = (invoiceId: string) => `muxledger.burn.${invoiceId}`;

/** For browsers that block storage. */
const inMemory = new Map<string, `0x${string}`>();

/** Burns that were not delivered yet. Kept past the tab, because they are money. */
export const pendingBurn = {
  read(invoiceId: string): `0x${string}` | null {
    try {
      return burnHash(localStorage.getItem(burnKey(invoiceId)));
    } catch {
      return inMemory.get(invoiceId) ?? null;
    }
  },
  save(invoiceId: string, hash: `0x${string}`): void {
    inMemory.set(invoiceId, hash);
    try {
      localStorage.setItem(burnKey(invoiceId), hash);
    } catch {
      // After this tab, the link with ?base= still finishes the payment.
    }
  },
  forget(invoiceId: string): void {
    inMemory.delete(invoiceId);
    try {
      localStorage.removeItem(burnKey(invoiceId));
    } catch {
      // Nothing was stored either.
    }
  },
};

/** Returns a transaction hash on Base, or null when it is not one. */
export function burnHash(value: unknown): `0x${string}` | null {
  return typeof value === 'string' && TRANSACTION_HASH.test(value)
    ? (value as `0x${string}`)
    : null;
}

/** Pays, and returns the transaction on Stellar that the invoice will show. */
export async function payFromBase(
  method: BaseMethod,
  { amountMinor, ...context }: Context & { readonly amountMinor: string },
): Promise<string> {
  const { checkout, receiverId, report } = context;
  report(method === 'test' ? 'Creating a test account on Base' : 'Waiting for your wallet');
  const [base, client] = await Promise.all([loadBase(), stellarClient()]);
  // First of all, because a burn for the wrong contract could not be undone.
  const target = await client.cctpTarget({ receiverId, address: checkout.address });

  const payer =
    method === 'test'
      ? await fundedTestPayer(checkout.assetContractId, amountMinor, report)
      : await base.walletPayer();
  report(
    method === 'test'
      ? 'Paying from the account on Base'
      : 'Approve two requests in your wallet: the first allows the payment, the second makes it',
  );
  const burned = await base
    .burnOnBase(payer, {
      ...target,
      amountMinor,
      onSent: (hash) => pendingBurn.save(checkout.id, hash),
    })
    .catch((error: unknown) => stillPending(error, checkout.id));
  // Not always the one that was sent: a wallet can replace it to speed it up.
  return deliverBurn(burned, context);
}

/** Forgets a burn when the error says that there is none to deliver, and passes it on. */
function stillPending(error: unknown, invoiceId: string): never {
  const delivered = error instanceof Error && 'code' in error && error.code === 'DELIVERED';
  const noPayment = error instanceof Error && 'noPayment' in error && error.noPayment === true;
  if (delivered || noPayment) {
    pendingBurn.forget(invoiceId);
  }
  throw error;
}

/** Finishes a payment that has left Base, also one from another tab or day. */
export async function deliverBurn(burned: `0x${string}`, context: Context): Promise<string> {
  const { id } = context.checkout;
  // One from a link is not remembered yet, and this attempt may fail.
  pendingBurn.save(id, burned);
  const hash = await deliver(burned, context).catch((error: unknown) => stillPending(error, id));
  pendingBurn.forget(id);
  return hash;
}

async function deliver(
  burned: `0x${string}`,
  { checkout, receiverId, report }: Context,
): Promise<string> {
  report('Paid on Base. Waiting for Circle to confirm it');
  const [base, client] = await Promise.all([loadBase(), stellarClient()]);
  const [target, latestLedger] = await Promise.all([
    client.cctpTarget({ receiverId, address: checkout.address }),
    client.latestLedger(),
  ]);
  const [signed] = await Promise.all([
    base.signedBurn(burned, target, {
      latestLedger,
      onSlow: () =>
        report(
          'Paid on Base. Circle is taking the slow way, up to 20 minutes. You can close this page and open it again later',
        ),
    }),
    // Somebody on Stellar has to deliver it, so have an account ready by then.
    withTestAccount(async () => undefined),
  ]);
  report('Circle confirmed it. Delivering it on Stellar');
  const { hash } = await withTestAccount((signer, stellar) =>
    stellar.deliver(signer, { receiverId, ...signed }),
  );
  return hash;
}

/**
 * A throwaway account on Base with enough USDC. No faucet gives USDC to a program
 * there, so it comes from a Stellar test account, through Circle as well. What is
 * left from a payment before is used first.
 */
async function fundedTestPayer(
  assetContractId: string,
  amountMinor: string,
  report: Context['report'],
): Promise<BasePayer> {
  const base = await loadBase();
  const key = (testKey.read() as TestKey | null) ?? base.createTestKey();
  testKey.write(key);
  const address = base.testAddress(key);
  const missing = BigInt(await base.missingFunds(address, amountMinor));
  if (missing > 0n) {
    const needed = (missing + FORWARD_FEE_MINOR).toString();
    await withTestAccount(async (signer, client) => {
      await buyWithTestXlm(signer, client, {
        assetContractId,
        amountMinor: needed,
        onBuying: () => report('Getting it test USDC on Stellar'),
      });
      report('Moving that USDC to the account on Base');
      await client.sendToBase(signer, {
        usdcContractId: assetContractId,
        amountMinor: needed,
        to: address,
      });
    });
    await base.waitForFunds(address, amountMinor);
  }
  return base.testPayer(key);
}
