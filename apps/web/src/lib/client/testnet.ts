import type {
  Keypair as StellarKeypair,
  Signer,
  StellarClient,
  StellarTransactionError,
} from '@muxledger/stellar/client';

const TEST_ACCOUNT_KEY = 'muxledger.testAccount';

/** The Stellar SDK is large, so it loads only when someone starts a payment. */
const loadStellar = () => import('@muxledger/stellar/client');

export async function stellarClient(): Promise<StellarClient> {
  const { StellarClient } = await loadStellar();
  return new StellarClient();
}

/** A problem the wallet reported before anything was signed. */
class WalletError extends Error {}

export interface TransactionFailure {
  readonly message: string;
  /** Set only when the transaction was sent and may still have gone through. */
  readonly unconfirmedHash: string | null;
}

/** Turns whatever was thrown into something a payer can act on. */
export function describeFailure(error: unknown): TransactionFailure {
  if (isTransactionError(error)) {
    return {
      message: error.message,
      unconfirmedHash: error.code === 'UNCONFIRMED' ? error.hash : null,
    };
  }
  return {
    message:
      error instanceof WalletError
        ? error.message
        : 'Something went wrong before anything was sent. Check your connection and try again.',
    unconfirmedHash: null,
  };
}

/** By name, because the class itself is in the lazily loaded chunk. */
function isTransactionError(error: unknown): error is StellarTransactionError {
  return error instanceof Error && error.name === 'StellarTransactionError';
}

/** Storage can be blocked, and then the account simply lasts for one payment. */
const saved = {
  read(): string | null {
    try {
      return sessionStorage.getItem(TEST_ACCOUNT_KEY);
    } catch {
      return null;
    }
  },
  write(secret: string): void {
    try {
      sessionStorage.setItem(TEST_ACCOUNT_KEY, secret);
    } catch {
      // Nothing to do: the next payment creates another account.
    }
  },
};

function savedKeypair(Keypair: typeof StellarKeypair): StellarKeypair | null {
  const secret = saved.read();
  try {
    return secret === null ? null : Keypair.fromSecret(secret);
  } catch {
    return null;
  }
}

/**
 * Runs `send` with a throwaway testnet account, funded by Friendbot and kept for
 * this tab so a second payment does not wait for another one. It never holds
 * real money. A saved account that is unusable, or gone since the last testnet
 * reset, is replaced once.
 */
export async function withTestAccount<T>(
  send: (signer: Signer, client: StellarClient) => Promise<T>,
): Promise<T> {
  const { Keypair, StellarClient, keypairSigner } = await loadStellar();
  const client = new StellarClient();

  const reusable = savedKeypair(Keypair);
  if (reusable !== null) {
    try {
      return await send(keypairSigner(reusable), client);
    } catch (error) {
      // Only when nothing was sent, or this would pay a second time.
      if (!isTransactionError(error) || error.code !== 'NOT_FUNDED') {
        throw error;
      }
    }
  }
  const keypair = await client.createTestAccount();
  saved.write(keypair.secret());
  return send(keypairSigner(keypair), client);
}

/** Connects the Varial extension (Freighter until late 2026). The key never leaves the wallet. */
export async function varialSigner(): Promise<Signer> {
  const [varial, { TESTNET_PASSPHRASE }] = await Promise.all([
    import('@stellar/varial-sdk'),
    loadStellar(),
  ]);
  const { isConnected } = await varial.isConnected();
  if (!isConnected) {
    throw new WalletError('Varial is not installed in this browser.');
  }
  const { address, error } = await varial.requestAccess();
  if (error || address === '') {
    throw new WalletError('Varial did not share an account.');
  }
  const { networkPassphrase } = await varial.getNetwork();
  if (networkPassphrase !== TESTNET_PASSPHRASE) {
    throw new WalletError('Switch Varial to Test Net and try again.');
  }
  return {
    address,
    sign: async (unsignedXdr) => {
      const signed = await varial.signTransaction(unsignedXdr, { networkPassphrase, address });
      if (signed.error) {
        throw new WalletError('You declined the transaction in Varial.');
      }
      return signed.signedTxXdr;
    },
  };
}
