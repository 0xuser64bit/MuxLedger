import type {
  Keypair as StellarKeypair,
  Signer,
  StellarClient,
  StellarTransactionError,
} from '@muxledger/stellar/client';

/** The faucet hands out only this. */
const TESTNET_XLM = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

/**
 * What a test account can buy with it on Stellar's own exchange. Circle's faucet
 * for testnet USDC needs a person and a captcha.
 */
const TESTNET_USDC = {
  contractId: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
  code: 'USDC',
  issuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
} as const;

/** Circle moves only its own USDC between chains. */
export function isCircleUsdc(assetContractId: string): boolean {
  return assetContractId === TESTNET_USDC.contractId;
}

/** Whether paying needs no wallet, only a throwaway account. */
export function canTestAccountPay(assetContractId: string): boolean {
  return assetContractId === TESTNET_XLM || isCircleUsdc(assetContractId);
}

/** Gets a test account what it is about to pay with. In XLM it already has that. */
export async function buyWithTestXlm(
  signer: Signer,
  client: StellarClient,
  {
    assetContractId,
    amountMinor,
    onBuying,
  }: {
    readonly assetContractId: string;
    readonly amountMinor: string;
    readonly onBuying: () => void;
  },
): Promise<void> {
  if (isCircleUsdc(assetContractId)) {
    onBuying();
    await client.buyWithXlm(signer, { ...TESTNET_USDC, amountMinor });
  }
}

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
export function describeFailure(
  error: unknown,
  otherwise = 'Something went wrong before anything was sent. Check your connection and try again.',
): TransactionFailure {
  if (isTransactionError(error)) {
    return {
      message: error.message,
      unconfirmedHash: error.code === 'UNCONFIRMED' ? error.hash : null,
    };
  }
  return {
    message: error instanceof WalletError || isBaseError(error) ? error.message : otherwise,
    unconfirmedHash: null,
  };
}

/** By name, because the class itself is in the lazily loaded chunk. */
function isTransactionError(error: unknown): error is StellarTransactionError {
  return error instanceof Error && error.name === 'StellarTransactionError';
}

function isBaseError(error: unknown): error is Error {
  return error instanceof Error && error.name === 'BasePaymentError';
}

/** The key of a test account. Storage can be blocked, and then it lasts for one payment. */
export function sessionValue(name: string) {
  return {
    read(): string | null {
      try {
        return sessionStorage.getItem(name);
      } catch {
        return null;
      }
    },
    write(value: string): void {
      try {
        sessionStorage.setItem(name, value);
      } catch {
        // Nothing to do: the next payment creates another account.
      }
    },
  };
}

const saved = sessionValue('muxledger.testAccount');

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
