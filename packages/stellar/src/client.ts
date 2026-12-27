import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  extractBaseAddress,
  nativeToScVal,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import { Api, Server, assembleTransaction } from '@stellar/stellar-sdk/rpc';

/**
 * Builds and submits testnet transactions. Runs in the browser (checkout) and
 * in scripts. The API and worker never import it: they only read the chain.
 */

export const TESTNET_PASSPHRASE = Networks.TESTNET;
export const TESTNET_RPC_URL = 'https://soroban-testnet.stellar.org';

/** How long the network may still accept a transaction after it is built. */
const TIMEOUT_SECONDS = 60;
/** How long to keep asking an unreachable network about a sent transaction. */
const SILENCE_MS = 30_000;
const REQUEST_TIMEOUT_MS = 15_000;
const POLL_MS = 1000;
const FAUCET_ATTEMPTS = 3;
const FRIENDBOT_URL = 'https://friendbot.stellar.org';

export type SignTransaction = (unsignedXdr: string) => Promise<string>;

export interface Signer {
  readonly address: string;
  readonly sign: SignTransaction;
}

export interface SubmittedTransaction {
  readonly hash: string;
  readonly returnValue: unknown;
}

/**
 * `UNCONFIRMED` is the only code that leaves the outcome open: the transaction
 * was sent and may still have been applied. Every other code means no money moved.
 */
export type StellarTransactionErrorCode =
  'NOT_FUNDED' | 'REJECTED' | 'UNREACHABLE' | 'EXPIRED' | 'UNCONFIRMED';

export class StellarTransactionError extends Error {
  readonly code: StellarTransactionErrorCode;
  /** Set once a transaction has been sent. */
  readonly hash: string | null;

  constructor(code: StellarTransactionErrorCode, message: string, hash: string | null = null) {
    super(message);
    this.name = 'StellarTransactionError';
    this.code = code;
    this.hash = hash;
  }
}

/**
 * What the numbered errors of a contract call mean. From 10 on they come from the
 * asset: 10 is too little balance, 13 an account that never accepted the asset.
 */
type ContractErrors = Readonly<
  Record<number, readonly [code: StellarTransactionErrorCode, message: string]>
>;

const TRANSFER_ERRORS: ContractErrors = {
  10: ['NOT_FUNDED', 'This account does not hold enough to pay that amount.'],
  13: ['NOT_FUNDED', 'This account does not hold the asset this payment is made in.'],
};
const SETTLE_ERRORS: ContractErrors = {
  2: ['REJECTED', 'There is nothing above the reserve to settle right now.'],
  13: [
    'REJECTED',
    'The payout account has not accepted this asset yet. The money stays in the treasury until its owner adds a trustline for it.',
  ],
};
const REFUND_ERRORS: ContractErrors = {
  3: ['REJECTED', 'This payment was already refunded.'],
  10: ['REJECTED', 'The treasury does not hold enough for this refund.'],
  13: ['REJECTED', 'That account does not accept this asset, so it cannot be refunded there.'],
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Runs a request made before anything is sent, so a failure is safe to retry. */
async function reach<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch {
    throw new StellarTransactionError(
      'UNREACHABLE',
      'Stellar testnet did not answer, so nothing was sent. Check your connection and try again.',
    );
  }
}

function addressArgument(address: string): xdr.ScVal {
  try {
    return new Address(address).toScVal();
  } catch {
    throw new StellarTransactionError('REJECTED', 'That is not a valid Stellar address.');
  }
}

/** Signs in memory. For throwaway testnet keys and scripts only. */
export function keypairSigner(keypair: Keypair): Signer {
  return {
    address: keypair.publicKey(),
    sign: async (unsignedXdr) => {
      const transaction = TransactionBuilder.fromXDR(unsignedXdr, TESTNET_PASSPHRASE);
      transaction.sign(keypair);
      return transaction.toXDR();
    },
  };
}

export class StellarClient {
  private readonly server: Server;

  constructor(rpcUrl: string = TESTNET_RPC_URL) {
    this.server = new Server(rpcUrl, { timeout: REQUEST_TIMEOUT_MS });
  }

  /** Creates an account holding free testnet XLM. */
  async createTestAccount(): Promise<Keypair> {
    const keypair = Keypair.random();
    const address = keypair.publicKey();
    // The faucet is shared by everyone on testnet and turns some requests down.
    for (let attempt = 1; attempt <= FAUCET_ATTEMPTS; attempt += 1) {
      const response = await fetch(`${FRIENDBOT_URL}?addr=${address}`, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }).catch(() => null);
      // Friendbot answers before every RPC node has the new account. Without a
      // good answer it may still have funded it, so look once.
      for (let look = 0; look < (response?.ok ? 15 : 1); look += 1) {
        if ((await this.loadAccount(address).catch(() => null)) !== null) {
          return keypair;
        }
        if (response?.ok || attempt < FAUCET_ATTEMPTS) {
          await wait(POLL_MS);
        }
      }
      if (response?.ok) {
        break;
      }
    }
    throw new StellarTransactionError(
      'UNREACHABLE',
      'The testnet faucet did not fund a test account. Wait a minute and try again.',
    );
  }

  /** Pays any address, including a CAP-84 `W...` deposit address. */
  async transfer(
    signer: Signer,
    args: { assetContractId: string; to: string; amountMinor: string },
  ): Promise<SubmittedTransaction> {
    return this.submit(
      signer,
      new Contract(args.assetContractId).call(
        'transfer',
        new Address(signer.address).toScVal(),
        addressArgument(args.to),
        nativeToScVal(args.amountMinor, { type: 'i128' }),
      ),
      TRANSFER_ERRORS,
    );
  }

  /** Sweeps the treasury to its settlement address. Any account may sign. */
  settle(
    signer: Signer,
    args: { treasuryId: string; assetContractId: string },
  ): Promise<SubmittedTransaction> {
    return this.submit(
      signer,
      new Contract(args.treasuryId).call('settle', new Address(args.assetContractId).toScVal()),
      SETTLE_ERRORS,
    );
  }

  /**
   * Returns a payment. The treasury admin must sign. The contract would also
   * "refund" to itself, which moves nothing and uses up the payment's only refund.
   */
  async refund(
    signer: Signer,
    args: {
      treasuryId: string;
      assetContractId: string;
      to: string;
      amountMinor: string;
      paymentRef: string;
    },
  ): Promise<SubmittedTransaction> {
    const to = addressArgument(args.to);
    if (extractBaseAddress(args.to) === args.treasuryId) {
      throw new StellarTransactionError(
        'REJECTED',
        'That address belongs to the treasury itself, so the payer would get nothing. Enter an address of theirs.',
      );
    }
    return this.submit(
      signer,
      new Contract(args.treasuryId).call(
        'refund',
        new Address(args.assetContractId).toScVal(),
        to,
        nativeToScVal(args.amountMinor, { type: 'i128' }),
        nativeToScVal(Buffer.from(args.paymentRef, 'hex'), { type: 'bytes' }),
      ),
      REFUND_ERRORS,
      "Only the treasury's admin account can refund. Switch to it in your wallet and try again.",
    );
  }

  /** Uploads and creates a treasury, and returns its `C...` ID. */
  async deployTreasury(
    signer: Signer,
    args: { wasm: Uint8Array; admin: string; settlementAddress: string },
  ): Promise<string> {
    const upload = await this.submit(
      signer,
      Operation.uploadContractWasm({ wasm: Buffer.from(args.wasm) }),
    );
    const create = await this.submit(
      signer,
      Operation.createCustomContract({
        address: new Address(signer.address),
        wasmHash: upload.returnValue as Buffer,
        constructorArgs: [
          new Address(args.admin).toScVal(),
          new Address(args.settlementAddress).toScVal(),
        ],
      }),
    );
    return create.returnValue as string;
  }

  /**
   * Accepts an asset, so the signer can hold it. Every account needs this once
   * for every asset except XLM. The treasury does not, because it is a contract.
   */
  trust(signer: Signer, assetContractId: string): Promise<SubmittedTransaction> {
    return this.submit(
      signer,
      new Contract(assetContractId).call('trust', new Address(signer.address).toScVal()),
    );
  }

  /** Creates an asset issued by the signer, and returns its `C...` ID. */
  async deployAsset(signer: Signer, code: string): Promise<string> {
    const asset = new Asset(code, signer.address);
    await this.submit(signer, Operation.createStellarAssetContract({ asset }));
    return asset.contractId(TESTNET_PASSPHRASE);
  }

  async latestLedger(): Promise<number> {
    return (await this.server.getLatestLedger()).sequence;
  }

  /** Returns null when the account does not exist. Throws when nobody answers. */
  private async loadAccount(address: string): Promise<Account | null> {
    const accountId = Keypair.fromPublicKey(address).xdrPublicKey();
    const { entries } = await this.server.getLedgerEntries(
      xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId })),
    );
    const entry = entries[0]?.val;
    return entry?.type === 'account' ? new Account(address, entry.value.seqNum.toString()) : null;
  }

  private async submit(
    signer: Signer,
    operation: xdr.Operation,
    contractErrors: ContractErrors = {},
    wrongSigner = 'Another account has to approve this transaction.',
  ): Promise<SubmittedTransaction> {
    const source = await reach(this.loadAccount(signer.address));
    if (source === null) {
      throw new StellarTransactionError(
        'NOT_FUNDED',
        'This account does not exist on testnet yet. Fund it and try again.',
      );
    }

    const transaction = new TransactionBuilder(source, {
      fee: BASE_FEE,
      networkPassphrase: TESTNET_PASSPHRASE,
    })
      .addOperation(operation)
      .setTimeout(TIMEOUT_SECONDS)
      .build();

    // Simulation adds the resource footprint and fee, and catches most failures
    // before the payer is asked to sign.
    const simulation = await reach(this.server.simulateTransaction(transaction));
    if (Api.isSimulationError(simulation)) {
      const contractError = Number(/Error\(Contract, #(\d+)\)/.exec(simulation.error)?.[1]);
      const [code, message] = contractErrors[contractError] ?? [
        'REJECTED',
        `The network would reject this transaction. ${simulation.error.split('\n')[0] ?? ''}`.trim(),
      ];
      throw new StellarTransactionError(code, message);
    }
    // Simulation passes without the approval of other accounts and only lists it.
    // Sent without one, the transaction fails and still costs a fee.
    if (
      simulation.result?.auth.some(
        ({ credentials }) => credentials.type !== 'sorobanCredentialsSourceAccount',
      )
    ) {
      throw new StellarTransactionError('REJECTED', wrongSigner);
    }

    const signed = await signer.sign(assembleTransaction(transaction, simulation).build().toXDR());
    return this.sendAndConfirm(TransactionBuilder.fromXDR(signed, TESTNET_PASSPHRASE));
  }

  /**
   * From here on a lost answer does not mean a lost payment, so failed requests
   * are asked again instead of reported as a failure. Sending the same signed
   * transaction twice is safe: the network applies it once.
   */
  private async sendAndConfirm(
    transaction: ReturnType<typeof TransactionBuilder.fromXDR>,
  ): Promise<SubmittedTransaction> {
    const hash = Buffer.from(transaction.hash()).toString('hex');
    const expiresAt = Number(
      ('timeBounds' in transaction ? transaction : transaction.innerTransaction).timeBounds
        ?.maxTime ?? Infinity,
    );
    let queued = false;
    let mayHaveArrived = false;
    let lastAnswerAt = Date.now();

    while (Date.now() - lastAnswerAt < SILENCE_MS) {
      if (!queued) {
        const sent = await this.server.sendTransaction(transaction).catch(() => null);
        if (sent?.status === 'ERROR' && !mayHaveArrived) {
          throw sent.errorResult?.result.type === 'txTooLate'
            ? new StellarTransactionError(
                'EXPIRED',
                'The approval took too long, so the network turned it down. Try again.',
              )
            : new StellarTransactionError('REJECTED', 'The network rejected this transaction.');
        }
        // An error after an unanswered attempt can mean that attempt went through.
        queued = sent !== null && sent.status !== 'TRY_AGAIN_LATER';
        mayHaveArrived ||= sent === null;
      }

      const result = await this.server.getTransaction(hash).catch(() => null);
      if (result !== null) {
        lastAnswerAt = Date.now();
        if (result.status === Api.GetTransactionStatus.SUCCESS) {
          return {
            hash,
            returnValue:
              result.returnValue === undefined ? null : scValToNative(result.returnValue),
          };
        }
        if (result.status === Api.GetTransactionStatus.FAILED) {
          throw new StellarTransactionError(
            'REJECTED',
            'The transaction failed on Stellar. No money moved.',
            hash,
          );
        }
        // Ledgers past the time limit exist and none holds it, so none ever will.
        if (result.latestLedgerCloseTime > expiresAt) {
          throw new StellarTransactionError(
            'EXPIRED',
            'Stellar did not include this transaction in time. No money moved. Try again.',
            hash,
          );
        }
      }
      await wait(POLL_MS);
    }
    throw new StellarTransactionError(
      'UNCONFIRMED',
      'The transaction was sent, but Stellar stopped answering before it was confirmed.',
      hash,
    );
  }
}

export { Keypair } from '@stellar/stellar-sdk';
